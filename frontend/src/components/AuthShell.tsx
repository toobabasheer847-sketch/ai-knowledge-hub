import type { ReactNode } from "react";

export function AuthShell({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="auth-page">
      <section className="auth-aside" aria-label="About AI Knowledge Hub">
        <a className="brand" href="/" aria-label="AI Knowledge Hub home">
          <span className="brand-mark" aria-hidden="true">K</span>
          <span>Knowledge Hub</span>
        </a>
        <div className="aside-copy">
          <p className="aside-kicker">Your ideas, in context.</p>
          <h1>Make knowledge work for you.</h1>
          <p>
            A thoughtful space to organize what you know and find what matters.
          </p>
        </div>
        <p className="aside-footnote">A clearer way to think, learn, and create.</p>
      </section>
      <section className="auth-content">
        <div className="auth-card">
          <p className="eyebrow">{eyebrow}</p>
          <h2>{title}</h2>
          <p className="auth-description">{description}</p>
          {children}
        </div>
        <p className="auth-footer">AI Knowledge Hub · Your private workspace</p>
      </section>
    </main>
  );
}
