"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Circle, Clock, ListOrdered, MapPin, Newspaper, Trophy, Users, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import type { NavSection } from "@/types/nav";

/** An icon for each page the Main Menu can link to, by its first path segment. */
const ICONS: Record<string, LucideIcon> = {
  leaderboard: ListOrdered,
  "tee-times": Clock,
  statistics: BarChart3,
  venues: MapPin,
  field: Users,
  records: Trophy,
  latest: Newspaper,
};

/** Tee Times and Statistics are tabs of the Leaderboard, so its cell stays lit on them, as theopen.com's does. */
const ALIASES: Record<string, string[]> = { "/leaderboard": ["/tee-times", "/statistics"] };

/**
 * theopen.com's phone menu: the Main Menu's top links in a navy bar fixed to the foot of the
 * screen, each an icon over its label, in equal cells split by a hairline. Shown below lg, where
 * the header's own row of links is hidden, so the main pages are always one tap away. The layout
 * pads the page by the bar's height there, so it never covers the footer.
 */
export function BottomNav({ links }: { links: NavSection[] }) {
  const pathname = usePathname();
  const isActive = (href: string) => [href, ...(ALIASES[href] ?? [])].some((h) => pathname === h || pathname.startsWith(`${h}/`));
  if (links.length === 0) return null;

  return (
    <nav
      aria-label="Main menu"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-primary-foreground/15 bg-primary pb-[env(safe-area-inset-bottom)] text-primary-foreground lg:hidden"
    >
      <ul className="flex h-14">
        {links.map((link) => {
          const Icon = ICONS[link.href.split("/")[1] ?? ""] ?? Circle;
          const active = isActive(link.href);
          return (
            <li key={link.label} className="flex-1 border-l border-primary-foreground/15 first:border-l-0">
              <Link
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-full flex-col items-center justify-center gap-1.5 text-white no-underline transition-colors hover:text-accent",
                  active && "text-accent",
                )}
              >
                <Icon className="h-[19px] w-[17px]" aria-hidden="true" />
                <span className="font-sans text-[10px] font-bold uppercase leading-none tracking-[0.5px]">{link.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
