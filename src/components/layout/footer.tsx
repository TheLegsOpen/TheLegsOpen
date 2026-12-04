import Link from "next/link";
import Image from "next/image";

import { Container } from "@/components/shared/container";
import { buildFooterLinks } from "@/data/navigation";
import type { NavLink } from "@/types/nav";
import { SITE } from "@/constants/site";
import type { SponsorEntry } from "@/lib/data/sponsors";
import type { SocialLink } from "@/lib/data/social-links";

function LogoWall({ entries }: { entries: SponsorEntry[] }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-10 gap-y-6">
      {entries.map((entry) => {
        if (!entry.logoUrl) {
          return (
            <span key={entry.name} className="text-sm">
              {entry.name}
            </span>
          );
        }

        // next/image rather than a plain <img>: these are editor-uploaded logos at whatever size they
        // happened to be exported, and the box is only 160x55. The patron wall was shipping 2.19MB of
        // PNG on *every* page of the site (one logo alone is 2,222,584 bytes at 3200px wide) to fill
        // 100 CSS pixels. Fixed width/height means no `sizes` is needed -- Next builds a two-entry
        // srcset from `imageSizes`, w=256 for 1x and w=384 for 2x, which is ample on either axis once
        // object-contain has letterboxed the logo into the box. object-contain also means the declared
        // 160x55 aspect never distorts a logo that is squarer or taller than its box. 160 wide, not
        // 100, so a wide wordmark logo isn't squeezed to ~20px tall; squarer logos are held by the
        // 55px height and look the same either way.
        const logo = (
          <Image
            src={entry.logoUrl}
            alt={entry.name}
            width={160}
            height={55}
            className="h-[55px] w-[160px] object-contain"
          />
        );

        return entry.websiteUrl ? (
          <a
            key={entry.name}
            href={entry.websiteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="transition-opacity hover:opacity-80"
          >
            {logo}
          </a>
        ) : (
          <span key={entry.name}>{logo}</span>
        );
      })}
    </div>
  );
}

interface FooterProps {
  logoUrl?: string;
  patrons: SponsorEntry[];
  officialSuppliers: SponsorEntry[];
  socialLinks: SocialLink[];
  legalLinks?: NavLink[];
}

export function Footer({ logoUrl, patrons, officialSuppliers, socialLinks, legalLinks = [] }: FooterProps) {
  const footerLinks = buildFooterLinks(legalLinks);
  return (
    <footer className="border-t border-border bg-primary text-primary-foreground">
      <Container className="flex flex-col items-center gap-6 py-14 text-center">
        <span className="text-xs font-semibold uppercase tracking-[0.2em] text-primary-foreground/60">Patrons</span>
        <LogoWall entries={patrons} />
      </Container>

      <div className="border-t border-primary-foreground/10">
        <Container className="flex flex-col items-center gap-6 py-14 text-center">
          <span className="text-xs font-semibold uppercase tracking-[0.2em] text-primary-foreground/60">
            Official Suppliers
          </span>
          <LogoWall entries={officialSuppliers} />
        </Container>
      </div>

      <div className="border-t border-primary-foreground/10">
        <Container className="flex flex-col gap-6 py-8 text-xs text-primary-foreground/70 sm:flex-row sm:items-center sm:justify-between">
          <ul className="flex flex-wrap items-center justify-center gap-y-2 sm:justify-start">
            {footerLinks.map((link, index) => (
              <li key={link.label} className="flex items-center">
                {index > 0 ? (
                  <span className="px-2 text-primary-foreground/25" aria-hidden="true">
                    |
                  </span>
                ) : null}
                <Link href={link.href} className="transition-colors hover:text-accent">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>

          {socialLinks.length ? (
            <ul className="flex justify-center gap-3">
              {socialLinks.map((social) => (
                <li key={social.platform}>
                  <Link
                    href={social.url}
                    aria-label={social.label}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-12 w-12 items-center justify-center rounded-full border border-primary-foreground/20 transition-colors hover:bg-primary-foreground/10"
                  >
                    {/* Same reason as the logo wall above -- a 24px icon does not need its full-size
                        upload. alt="" because the Link already carries an aria-label. */}
                    <Image src={social.iconUrl} alt="" width={24} height={24} className="h-6 w-6 object-contain" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </Container>
      </div>

      <div className="border-t border-primary-foreground/10 bg-primary-foreground/[0.03]">
        <Container className="flex flex-col gap-4 py-8 text-xs text-primary-foreground/60 sm:flex-row sm:items-center sm:justify-between">
          <Link href="/" className="flex items-center gap-2 font-display text-lg font-bold text-primary-foreground">
            {logoUrl ? (
              <Image src={logoUrl} alt="" width={28} height={28} className="h-7 w-7 rounded-full object-contain" />
            ) : null}
            {SITE.name}
          </Link>
          <p>
            © {new Date().getFullYear()} The Legs Open Championship.
          </p>
        </Container>
      </div>
    </footer>
  );
}
