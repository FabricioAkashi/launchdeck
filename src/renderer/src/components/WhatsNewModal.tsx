import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useLauncherStore } from '../store/useLauncherStore';

export const WhatsNewModal: React.FC = () => {
  const { whatsNewOpen, releaseHistory, appVersion, closeWhatsNew } = useLauncherStore();
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null);
  const selected = useMemo(
    () => releaseHistory.find((release) => release.version === selectedVersion) ?? releaseHistory[0],
    [releaseHistory, selectedVersion]
  );

  useEffect(() => {
    if (releaseHistory.length && !releaseHistory.some((release) => release.version === selectedVersion)) {
      setSelectedVersion(releaseHistory[0].version);
    }
  }, [releaseHistory, selectedVersion]);

  useEffect(() => {
    if (!whatsNewOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void closeWhatsNew();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [whatsNewOpen, closeWhatsNew]);

  if (!whatsNewOpen) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) void closeWhatsNew(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="whats-new-title" className="w-full max-w-[760px] h-[min(580px,calc(100vh-40px))] rounded-[16px] bg-[#19191D] border border-white/[0.08] shadow-2xl overflow-hidden flex flex-col">
        <header className="h-14 shrink-0 px-5 flex items-center justify-between border-b border-white/[0.06]">
          <div>
            <h2 id="whats-new-title" className="text-sm font-semibold text-[#EAECEF]">What’s New</h2>
            <p className="text-[11px] text-[#646975]">Launchdeck v{appVersion} · release history</p>
          </div>
          <button type="button" onClick={() => void closeWhatsNew()} aria-label="Close release history" className="h-8 w-8 rounded-[9px] text-[#9297A3] hover:text-[#EAECEF] hover:bg-[#25252C] flex items-center justify-center">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 min-h-0 flex">
          <nav aria-label="Release versions" className="w-[180px] shrink-0 border-r border-white/[0.06] p-2 overflow-y-auto">
            {releaseHistory.map((release, index) => (
              <button key={release.version} type="button" onClick={() => setSelectedVersion(release.version)} className={`w-full text-left px-3 py-2.5 rounded-[10px] mb-1 ${selected?.version === release.version ? 'bg-[#25252C] text-[#EAECEF]' : 'text-[#9297A3] hover:bg-[#202026] hover:text-[#EAECEF]'}`}>
                <span className="flex items-center justify-between gap-1 text-xs font-medium">
                  {release.version}
                  {index === 0 && <span className="text-[9px] px-1.5 py-0.5 rounded-full text-[#EAA46D] bg-[#E07A38]/15">Latest</span>}
                </span>
                {release.publishedAt && <span className="block mt-1 text-[10px] text-[#646975]">{new Date(release.publishedAt).toLocaleDateString()}</span>}
              </button>
            ))}
          </nav>

          <div className="flex-1 min-w-0 flex flex-col">
            <main className="flex-1 min-h-0 overflow-y-auto p-5">
              {selected ? (
                <>
                  <h3 className="text-xl font-semibold tracking-tight text-[#EAECEF]">{selected.name}</h3>
                  {selected.publishedAt && <p className="text-[11px] text-[#646975] mt-1">{new Date(selected.publishedAt).toLocaleDateString()}</p>}
                  <div className="mt-5 text-[13px] leading-6 text-[#C2C6CE] [&_h1]:text-lg [&_h1]:font-semibold [&_h1]:text-[#EAECEF] [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-[#EAECEF] [&_h3]:font-semibold [&_h3]:text-[#EAECEF] [&_a]:text-[#EA8949] [&_a]:underline [&_code]:font-mono [&_code]:text-[#EAA46D] [&_pre]:p-3 [&_pre]:rounded-lg [&_pre]:bg-[#111113] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        a: ({ href, children }) => (
                          <a
                            href={href}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(event) => {
                              event.preventDefault();
                              if (href && /^https?:\/\//i.test(href)) void window.launchdeck.openUrl(href);
                            }}
                          >
                            {children}
                          </a>
                        )
                      }}
                    >
                      {selected.body || 'No release notes were provided.'}
                    </ReactMarkdown>
                  </div>
                </>
              ) : <p className="text-sm text-[#9297A3]">Release notes are unavailable while offline.</p>}
            </main>
            <footer className="h-14 shrink-0 px-5 border-t border-white/[0.06] flex items-center justify-between">
              {selected?.htmlUrl && <a href={selected.htmlUrl} onClick={(event) => { event.preventDefault(); void window.launchdeck.openUrl(selected.htmlUrl); }} className="text-xs text-[#9297A3] hover:text-[#EAECEF] inline-flex items-center gap-1.5">View on GitHub <ExternalLink className="w-3 h-3" aria-hidden="true" /></a>}
              {!selected?.htmlUrl && <span />}
              <button type="button" onClick={() => void closeWhatsNew()} className="h-8 px-4 rounded-[9px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-xs">Got it</button>
            </footer>
          </div>
        </div>
      </section>
    </div>
  );
};
