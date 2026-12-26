import { useState } from 'react';
import { Check, Copy, RefreshCw, ShieldCheck, Terminal } from 'lucide-react';
import { formatTimeShort } from '../lib/formatters';
import type { McpStatusInfo } from '../types/trading';

interface McpServerPanelProps {
  mcpStatus: McpStatusInfo | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function McpServerPanel({ mcpStatus, loading, onRefresh }: McpServerPanelProps) {
  const [snippetTab, setSnippetTab] = useState<'json' | 'curl'>('json');
  const [copied, setCopied] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-strata-desk-url';
  const endpointUrl = `${origin}${mcpStatus?.endpointPath || '/api/mcp'}`;

  const jsonSnippet = JSON.stringify(
    {
      mcpServers: {
        'strata-desk': {
          url: endpointUrl,
          headers: {
            Authorization: 'Bearer YOUR_STRATA_MCP_TOKEN',
          },
        },
      },
    },
    null,
    2
  );

  const curlSnippet = `curl -sS -X POST "${endpointUrl}" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer $STRATA_MCP_TOKEN" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_strategy_parameters","arguments":{}}}'`;

  const activeSnippet = snippetTab === 'json' ? jsonSnippet : curlSnippet;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeSnippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be restricted in some sandboxed frames
    }
  };

  return (
    <div className="border border-slate-800/80 rounded-xl bg-[#111827] overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Terminal className="w-4 h-4 text-[#38BDF8] shrink-0" />
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-white">
              MCP Server Export (Model Context Protocol)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Connect Claude Desktop, Cursor, or external LLM tools to query live feeds, order books, and strategy settings (read-only &amp; paper-safe).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
              mcpStatus?.tokenConfigured ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                mcpStatus?.tokenConfigured ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            {mcpStatus?.tokenConfigured ? 'Token ready' : 'Needs STRATA_MCP_TOKEN'}
          </span>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] rounded-lg border border-slate-700/80 bg-[#0B0F17] text-slate-200 hover:bg-[#161F30] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="p-5 grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Endpoint details + Setup snippet */}
        <div className="xl:col-span-7 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-[#0B0F17] border border-slate-800/80 rounded-lg p-3.5">
            <div className="sm:col-span-2 min-w-0">
              <div className="text-[11px] text-slate-500">Streamable HTTP Endpoint</div>
              <div className="font-mono text-slate-200 truncate mt-0.5">{endpointUrl}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">Last Desk Sync</div>
              <div className="font-mono tabular-nums text-slate-300 mt-0.5">
                {mcpStatus?.lastSyncedAt ? formatTimeShort(mcpStatus.lastSyncedAt) : 'Waiting…'}
                {mcpStatus?.syncedSymbol ? ` · ${mcpStatus.syncedSymbol}` : ''}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 text-xs text-slate-400">
            <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Set <span className="font-mono text-slate-200">STRATA_MCP_TOKEN</span> (12+ random characters) in{' '}
              <span className="text-slate-200 font-medium">Settings → Secrets</span> to unlock{' '}
              <span className="font-mono text-slate-300">/api/mcp</span>. Requests without a matching Bearer token are rejected, and no live order execution tools are exposed while live mode is on hold.
            </p>
          </div>

          <div className="border border-slate-800/80 rounded-lg bg-[#0B0F17] overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-800/80 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSnippetTab('json')}
                  className={`px-2.5 py-1 text-[11px] rounded transition-colors cursor-pointer ${
                    snippetTab === 'json'
                      ? 'bg-[#1C273B] text-white font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  MCP Client JSON
                </button>
                <button
                  type="button"
                  onClick={() => setSnippetTab('curl')}
                  className={`px-2.5 py-1 text-[11px] rounded transition-colors cursor-pointer ${
                    snippetTab === 'curl'
                      ? 'bg-[#1C273B] text-white font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  cURL Test
                </button>
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border border-slate-700/80 bg-[#111827] text-slate-200 hover:bg-[#161F30] cursor-pointer"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="p-3.5 text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed">
              {activeSnippet}
            </pre>
          </div>
        </div>

        {/* Right: Exposed read-only tools roster */}
        <div className="xl:col-span-5 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">
              Exported tools ({mcpStatus?.tools.length ?? 6})
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              MCP {mcpStatus?.protocolVersion || '2025-03-26'}
            </span>
          </div>
          <div className="border border-slate-800/80 rounded-lg bg-[#0D131F] divide-y divide-slate-800/60">
            {(mcpStatus?.tools ?? []).map((tool) => (
              <div key={tool.name} className="px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-medium text-[#38BDF8]">
                    {tool.name}
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">
                    {tool.parameters.length > 0 ? tool.parameters.join(', ') : 'no args'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                  {tool.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
