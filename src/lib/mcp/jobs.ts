import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import type { ParsedResume } from '@/lib/resume/parser';

const BLOCKED_TOOLS = new Set(['post_job']);

export interface RawJobListing {
  id: string;
  title: string;
  company: string;
  location: string;
  url: string;
  description: string;
  skills: string[];
  experienceYears?: number | null;
  seniority?: string;
}

interface McpToolInfo {
  name: string;
  inputSchema?: {
    properties?: Record<string, { type?: string; description?: string }>;
    required?: string[];
  };
}

function assertToolAllowed(toolName: string): void {
  if (BLOCKED_TOOLS.has(toolName.toLowerCase())) {
    throw new Error(`Security guard: MCP tool "${toolName}" is blocked.`);
  }
}

async function connectMcpClient(): Promise<Client> {
  const mcpUrl = process.env.ALUMNX_MCP_URL;
  if (!mcpUrl) {
    throw new Error(
      'Job search service is not configured. Please set ALUMNX_MCP_URL.'
    );
  }

  const targetUrl = new URL(mcpUrl);
  const client = new Client(
    { name: 'alumnx-ai-assistant', version: '1.0.0' },
    { capabilities: {} }
  );

  try {
    const transport = new StreamableHTTPClientTransport(targetUrl);
    await client.connect(transport);
    return client;
  } catch {
    // Fallback to SSE transport if server uses legacy SSE
    const sseTransport = new SSEClientTransport(targetUrl);
    await client.connect(sseTransport);
    return client;
  }
}

async function safeCallTool(
  client: Client,
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  assertToolAllowed(name);
  const result = await client.callTool({ name, arguments: args });
  return result;
}

function parseToolResponseToJobs(result: unknown): RawJobListing[] {
  if (!result || typeof result !== 'object') return [];
  const resObj = result as {
    content?: Array<{ type?: string; text?: string }>;
    structuredContent?: unknown;
  };

  let payload: unknown = resObj.structuredContent;
  if (!payload && Array.isArray(resObj.content)) {
    const textPart = resObj.content.find((c) => c.type === 'text' && c.text);
    if (textPart?.text) {
      try {
        payload = JSON.parse(textPart.text);
      } catch {
        payload = null;
      }
    }
  }

  if (!payload) return [];

  const list = Array.isArray(payload)
    ? payload
    : typeof payload === 'object' && payload !== null
      ? ((payload as Record<string, unknown>).jobs ??
          (payload as Record<string, unknown>).results ??
          (payload as Record<string, unknown>).data ??
          [])
      : [];

  if (!Array.isArray(list)) return [];

  return list
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item, idx) => {
      const title = String(item.title ?? item.job_title ?? item.role ?? 'Untitled Role');
      const company = String(item.company ?? item.company_name ?? item.organization ?? 'Alumnx Partner');
      const location = String(item.location ?? item.city ?? item.work_mode ?? 'Remote / Hybrid');
      const url = String(item.url ?? item.link ?? item.apply_url ?? item.job_url ?? '#');
      const description = String(
        item.description ?? item.summary ?? item.requirements ?? ''
      );
      const rawSkills = item.skills ?? item.required_skills ?? item.tags ?? [];
      const skills = Array.isArray(rawSkills)
        ? rawSkills.map((s) => String(s).trim()).filter(Boolean)
        : typeof rawSkills === 'string'
          ? rawSkills
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : [];
      const id = String(
        item.id ?? item.job_id ?? `${company}-${title}-${idx}`.toLowerCase()
      );
      const experienceYears =
        typeof item.years_of_experience === 'number'
          ? item.years_of_experience
          : typeof item.min_experience === 'number'
            ? item.min_experience
            : null;
      const seniority =
        typeof item.seniority === 'string'
          ? item.seniority
          : typeof item.level === 'string'
            ? item.level
            : undefined;

      return {
        id,
        title,
        company,
        location,
        url,
        description,
        skills,
        experienceYears,
        seniority,
      };
    });
}

function buildAdaptedArgs(
  tool: McpToolInfo | undefined,
  candidates: Record<string, unknown>
): Record<string, unknown> {
  const props = tool?.inputSchema?.properties;
  if (!props) return candidates;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(props)) {
    if (candidates[key] !== undefined) {
      out[key] = candidates[key];
    }
  }
  // If no keys matched directly, pass the first string/array property with sensible fallback
  if (Object.keys(out).length === 0) {
    const firstKey = Object.keys(props)[0];
    if (firstKey) {
      const firstValue = Object.values(candidates).find((v) => v !== undefined);
      if (firstValue !== undefined) {
        out[firstKey] = firstValue;
      }
    }
  }
  return out;
}

export async function searchJobsViaMcp(
  parsed: ParsedResume
): Promise<{ jobs: RawJobListing[]; toolNames: string[] }> {
  const client = await connectMcpClient();
  try {
    const toolsRes = await client.listTools();
    const tools: McpToolInfo[] = (toolsRes.tools ?? []).map((t) => ({
      name: t.name,
      inputSchema: t.inputSchema as McpToolInfo['inputSchema'],
    }));

    // Log tool names and input schemas (never log ALUMNX_MCP_URL)
    console.info(
      '[MCP] Available tools:',
      JSON.stringify(
        tools.map((t) => ({ name: t.name, inputSchema: t.inputSchema }))
      )
    );

    const toolMap = new Map(tools.map((t) => [t.name, t]));
    const collected: RawJobListing[] = [];

    // 1. Call search_jobs_by_resume if available
    const resumeTool = toolMap.get('search_jobs_by_resume');
    if (resumeTool) {
      const resumeSummaryText = [
        parsed.summary,
        parsed.roles.length ? `Roles: ${parsed.roles.join(', ')}` : '',
        parsed.skills.length ? `Skills: ${parsed.skills.join(', ')}` : '',
        parsed.domains.length ? `Domains: ${parsed.domains.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('. ');

      const args = buildAdaptedArgs(resumeTool, {
        resume_text: resumeSummaryText,
        resume: resumeSummaryText,
        summary: parsed.summary,
        skills: parsed.skills,
        roles: parsed.roles,
        years_of_experience: parsed.years_of_experience ?? 0,
        query: resumeSummaryText,
        limit: 15,
      });

      try {
        const res = await safeCallTool(client, 'search_jobs_by_resume', args);
        collected.push(...parseToolResponseToJobs(res));
      } catch (err) {
        console.warn('[MCP] search_jobs_by_resume failed:', err);
      }
    }

    // 2. Run 3 to 4 search_jobs_by_keyword calls from top skills and likely titles
    const keywordTool = toolMap.get('search_jobs_by_keyword');
    if (keywordTool) {
      const queries = Array.from(
        new Set([
          ...parsed.roles.slice(0, 2),
          ...parsed.skills.slice(0, 2),
        ])
      ).slice(0, 4);

      if (queries.length === 0) {
        queries.push('AI Engineer');
      }

      for (const kw of queries) {
        const args = buildAdaptedArgs(keywordTool, {
          keyword: kw,
          query: kw,
          q: kw,
          keywords: kw,
          search: kw,
          limit: 10,
        });
        try {
          const res = await safeCallTool(client, 'search_jobs_by_keyword', args);
          collected.push(...parseToolResponseToJobs(res));
        } catch (err) {
          console.warn(`[MCP] search_jobs_by_keyword(${kw}) failed:`, err);
        }
      }
    }

    return {
      jobs: collected,
      toolNames: tools.map((t) => t.name),
    };
  } finally {
    try {
      await client.close();
    } catch {
      // Ignore close errors
    }
  }
}
