import { useCallback, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { Menu, X, Sun, Moon, Search } from "lucide-react";
import { useTheme } from "next-themes";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/context/AuthContext";
import { NotificationBell } from "@/components/NotificationBell";
import { CommandPalette, useCommandPaletteShortcut } from "@/components/CommandPalette";
import { UnreadBadge } from "@/components/UnreadBadge";
import { api } from "@/lib/api";
import { qk } from "@/lib/queryKeys";
import type { Conversation } from "@/lib/types";
import { cn } from "@/lib/utils";

const chatPath = "/student/chat";

const studentItems = [
  { label: "Dashboard", href: "/student/dashboard" },
  { label: "Rooms", href: "/student/rooms" },
  { label: "Find players", href: "/student/players" },
  { label: "Chat", href: chatPath },
  { label: "Tickets", href: "/student/tickets" },
  { label: "Busy times", href: "/student/busy-times" },
  { label: "Profile", href: "/student/profile" },
];

const adminItems = [
  { label: "Dashboard", href: "/admin/dashboard" },
  { label: "Lend & return", href: "/admin/lend" },
  { label: "Equipment", href: "/admin/equipment" },
  { label: "Rooms", href: "/admin/rooms" },
  { label: "Tickets", href: "/admin/tickets" },
  { label: "History", href: "/admin/history" },
  { label: "Announcements", href: "/admin/announcements" },
];

interface NavbarProps {
  role?: "student" | "admin";
}

// Controls on the bar: light text, court green under the pointer
const barButton =
  "hit relative inline-flex items-center justify-center gap-2 h-9 rounded-lg text-sm font-semibold text-court-foreground transition-colors hover:bg-court-rule active:translate-y-px focus-visible:outline-line [&_svg]:size-4";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * The surround of the court: a deep green bar. The tab of the current page is court green, so it opens
 * into the band of <PageHeader> right below it.
 */
const Navbar = ({ role = "student" }: NavbarProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();
  const { logout } = useAuth();
  const isDark = resolvedTheme === "dark";
  const toggleTheme = () => setTheme(isDark ? "light" : "dark");
  const togglePalette = useCallback((fn: (open: boolean) => boolean) => setPaletteOpen(fn), []);
  useCommandPaletteShortcut(role === "admin" ? togglePalette : noop);

  // Shares the chat page's list, so live updates keep the count right on every page
  const { data: unread = 0 } = useQuery({
    queryKey: qk.conversations,
    queryFn: () => api.get<Conversation[]>("/users/get-conversations"),
    enabled: role === "student",
    select: (conversations) => conversations.reduce((sum, c) => sum + c.unreadCount, 0),
  });

  const navItems = role === "admin" ? adminItems : studentItems;
  const homePath = role === "admin" ? "/admin/dashboard" : "/student/dashboard";

  return (
    <header className="fixed inset-x-0 top-0 z-50 bg-court-deep text-court-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-line focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-line-foreground"
      >
        Skip to content
      </a>
      <div className="shell">
        <div className="flex h-16 items-center justify-between gap-4">
          <Link to={homePath} className="flex shrink-0 items-center gap-2 focus-visible:outline-line">
            <span className="type-display whitespace-nowrap text-[1.875rem] leading-none">Smart SAC</span>
            {role === "admin" && (
              <span className="rounded-md bg-line px-1.5 py-0.5 text-xs font-bold text-line-foreground">Staff</span>
            )}
          </Link>

          <nav className="hidden items-stretch self-stretch xl:flex" aria-label="Main">
            {navItems.map((item) => (
              <NavLink
                key={item.href}
                to={item.href}
                end
                aria-label={item.href === chatPath && unread > 0 ? `${item.label}, ${unread} unread` : undefined}
                className={({ isActive }) =>
                  cn(
                    "flex items-center whitespace-nowrap px-3.5 text-sm font-semibold transition-colors focus-visible:outline-line focus-visible:-outline-offset-4",
                    isActive ? "bg-court text-court-line" : "text-court-muted hover:text-court-foreground active:bg-court"
                  )
                }
              >
                {item.label}
                {item.href === chatPath && <UnreadBadge count={unread} className="ml-1.5" />}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-1">
            {role === "admin" && (
              <button type="button" className={cn(barButton, "border border-court-rule px-3")} onClick={() => setPaletteOpen(true)}>
                <Search />
                <span className="hidden sm:inline">Search</span>
                <kbd className="hidden rounded-md bg-court px-1.5 font-sans text-xs text-court-muted sm:inline">
                  {isMac ? "⌘K" : "Ctrl K"}
                </kbd>
              </button>
            )}
            {role === "student" && <NotificationBell />}
            <div className={cn("hidden items-center gap-1", "xl:flex")}>
              <button
                type="button"
                className={cn(barButton, "w-9")}
                onClick={toggleTheme}
                aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
              >
                {isDark ? <Sun /> : <Moon />}
              </button>
              <button type="button" className={cn(barButton, "border border-court-rule px-3")} onClick={logout}>
                Sign out
              </button>
            </div>
            <button
              type="button"
              className={cn(barButton, "relative w-9", "xl:hidden")}
              onClick={() => setIsOpen((open) => !open)}
              aria-expanded={isOpen}
              aria-controls="mobile-nav"
              aria-label={isOpen ? "Close menu" : unread > 0 ? `Open menu, ${unread} unread chat ${unread === 1 ? "message" : "messages"}` : "Open menu"}
            >
              {isOpen ? <X /> : <Menu />}
              {!isOpen && <UnreadBadge count={unread} className="absolute -top-0.5 -right-0.5" />}
            </button>
          </div>
        </div>
      </div>

      {isOpen && (
        <div id="mobile-nav" className={cn("max-h-[calc(100dvh-4rem)] overflow-y-auto border-b-4 border-t border-b-line border-t-court-rule", "xl:hidden")}>
          <nav className="shell flex flex-col pb-5 pt-2" aria-label="Main">
            {navItems.map((item) => (
              <NavLink
                key={item.href}
                to={item.href}
                end
                aria-label={item.href === chatPath && unread > 0 ? `${item.label}, ${unread} unread` : undefined}
                onClick={() => setIsOpen(false)}
                className={({ isActive }) =>
                  cn(
                    "-mx-3 flex min-h-12 items-center rounded-lg px-3 text-lg font-semibold active:bg-court focus-visible:outline-line focus-visible:-outline-offset-2",
                    isActive ? "bg-court text-court-line" : "text-court-foreground"
                  )
                }
              >
                {item.label}
                {item.href === chatPath && <UnreadBadge count={unread} className="ml-1.5" />}
              </NavLink>
            ))}
            <div className="mt-2 flex items-center gap-2 border-t border-court-rule pt-4">
              <button type="button" className={cn(barButton, "px-3")} onClick={toggleTheme}>
                {isDark ? <Sun /> : <Moon />}
                {isDark ? "Light mode" : "Dark mode"}
              </button>
              <button
                type="button"
                className={cn(barButton, "ml-auto border border-court-rule px-3")}
                onClick={() => {
                  setIsOpen(false);
                  logout();
                }}
              >
                Sign out
              </button>
            </div>
          </nav>
        </div>
      )}

      {role === "admin" && <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />}
    </header>
  );
};

const noop = () => {};

export default Navbar;
