import { useEffect } from "react";
import { NavLink } from "react-router-dom";
import { PageBack } from "./PageBack";
import { useLanguage, type Language } from "./i18n";
import { legalSite, legalUi, policies, type PolicyKey } from "./legalContent";
import "./legal.css";

function usePolicyText() {
  const { language } = useLanguage();
  return (copy: Record<Language, string>) => copy[language];
}

export function LegalLinks({ footer = false }: { footer?: boolean }) {
  const text = usePolicyText();
  return (
    <nav
      className={footer ? "legal-footer-links" : "legal-tabs"}
      aria-label={text(legalUi.navigation)}
    >
      {(Object.keys(policies) as PolicyKey[]).map((key) => (
        <NavLink to={`/${key}`} key={key}>
          {text(policies[key].title)}
        </NavLink>
      ))}
    </nav>
  );
}

export function LegalPage({ policy }: { policy: PolicyKey }) {
  const text = usePolicyText();
  const { language } = useLanguage();
  const document = policies[policy];
  const region = text(legalSite.countryOrRegion);
  const title = text(document.title);
  useEffect(() => {
    const previous = window.document.title;
    window.document.title = `${title} | Piksy`;
    return () => {
      window.document.title = previous;
    };
  }, [title]);
  const date = new Intl.DateTimeFormat(language, {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${legalSite.updatedAt}T00:00:00Z`));

  return (
    <div className="legal-page">
      <PageBack />
      <LegalLinks />
      <header className="legal-heading">
        <h1>{title}</h1>
        <p>{text(document.description)}</p>
        <div className="legal-meta">
          <span>
            {text(legalUi.updated)}{" "}
            <time dateTime={legalSite.updatedAt}>{date}</time>
          </span>
          <span>
            {text(legalUi.operator)}：
            {legalSite.operatorName || text(legalUi.individual)}
            {region ? ` · ${region}` : ""}
          </span>
        </div>
      </header>
      {(!legalSite.operatorName || !region) && (
        <p className="legal-pending" role="note">
          {text(legalUi.pending)}
        </p>
      )}
      <p className="legal-summary">{text(document.summary)}</p>
      <p>{text(legalUi.paymentProvider)}</p>
      <div className="legal-reading-layout">
        <nav className="legal-contents" aria-label={text(legalUi.contents)}>
          <h2>{text(legalUi.contents)}</h2>
          <ol>
            {document.sections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{text(section.title)}</a>
              </li>
            ))}
            <li>
              <a href="#contact">{text(legalUi.contact)}</a>
            </li>
          </ol>
        </nav>
        <article className="legal-document" aria-label={title}>
          {document.sections.map((section, i) => (
            <section id={section.id} key={section.id}>
              <h2>
                {i + 1}. {text(section.title)}
              </h2>
              {section.paragraphs.map((paragraph, j) => (
                <p key={j}>{text(paragraph)}</p>
              ))}
              {section.links && (
                <ul className="legal-references">
                  {section.links.map((link) => (
                    <li key={link.href}>
                      <a
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
          <section id="contact" className="legal-contact">
            <h2>{text(legalUi.contact)}</h2>
            <p>{text(legalUi.contactBody)}</p>
            <a href={`mailto:${legalSite.email}`}>{legalSite.email}</a>
          </section>
        </article>
      </div>
    </div>
  );
}
