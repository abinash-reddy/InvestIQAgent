"use client";

import { cn } from "cn";
import { Calculator, ChevronDown, FileText, FolderOpen, GitCompareArrows, History, LayoutDashboard, Lock, Menu, Moon, Plus, Settings, Star, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { timeAgo } from "@/lib/format";
import { useMounted, useSettings, useStore } from "@/lib/storage/hooks";
import { Disclaimer, Wordmark } from "./bits";
import { CompanySearch } from "./company-search";

const NAV = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/research/new", label: "New Research", icon: Plus },
  { href: "/research", label: "My Research", icon: FolderOpen },
  { href: "/watchlist", label: "Watchlist", icon: Star },
  { href: "/compare", label: "Compare Companies", icon: GitCompareArrows },
  { href: "/analysis", label: "Financial Analysis", icon: Calculator },
  { href: "/reports", label: "Reports", icon: FileText },
  { href: "/settings", label: "Settings", icon: Settings },
];

function isActive(pathname: string, href: string) {
  if (href === "/research") return pathname === "/research" || (pathname.startsWith("/research/") && pathname !== "/research/new");
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Workspace" className="flex flex-col gap-0.5">
      {NAV.map((item) => {
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
              active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <item.icon className="size-4 shrink-0" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function PrivacyNote() {
  return (
    <div className="rounded-lg border border-hairline bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
      <p className="mb-1 flex items-center gap-1.5 font-medium text-foreground">
        <Lock className="size-3.5" /> Local workspace
      </p>
      No account or sign-in. Research, watchlist and documents are saved only in this browser.
    </div>
  );
}

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useMounted();
  const dark = !mounted || resolvedTheme === "dark";
  return (
    <Button variant="ghost" size="icon-lg" aria-label={dark ? "Switch to light theme" : "Switch to dark theme"} onClick={() => setTheme(dark ? "light" : "dark")}>
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}

function HistoryMenu() {
  const router = useRouter();
  const { items } = useStore("research");
  const recent = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 7);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-lg" aria-label="Research history" />}>
        <History />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">Research history</p>
        {recent.length === 0 && <p className="px-2 pb-2 text-sm text-muted-foreground">No research yet. Reports you generate appear here.</p>}
        {recent.map((r) => (
          <DropdownMenuItem key={r.id} onClick={() => router.push(`/research/${r.id}`)} className="flex items-center justify-between gap-3">
            <span className="truncate">{r.report.company.name}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(r.createdAt)}</span>
          </DropdownMenuItem>
        ))}
        {recent.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => router.push("/research")}>View all research</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function WorkspaceMenu() {
  const router = useRouter();
  const settings = useSettings();
  const initial = (settings.workspaceName.trim()[0] ?? "W").toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" className="h-9 gap-2 px-1.5" aria-label="Workspace menu" />}>
        <span className="grid size-7 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{initial}</span>
        <span className="hidden max-w-32 truncate text-sm md:block">{settings.workspaceName}</span>
        <ChevronDown className="hidden text-muted-foreground md:block" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <div className="px-2 py-1.5">
          <p className="truncate text-sm font-medium">{settings.workspaceName}</p>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
            <Lock className="size-3" /> Private to this browser, no account
          </p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push("/settings")}>Workspace settings</DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push("/settings#data")}>Export or clear local data</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push("/")}>Back to home page</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground">
        Skip to content
      </a>
      <aside data-print="hide" className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-hairline bg-card/60 px-3 py-4 lg:flex">
        <Wordmark href="/dashboard" className="mb-6 px-2" />
        <NavList />
        <div className="mt-auto">
          <PrivacyNote />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header data-print="hide" className="glass sticky top-0 z-40 flex h-14 items-center gap-2 border-x-0 border-t-0 px-3 sm:px-5">
          <Button variant="ghost" size="icon-lg" className="lg:hidden" aria-label="Open navigation" onClick={() => setMobileOpen(true)}>
            <Menu />
          </Button>
          <CompanySearch
            className="max-w-md flex-1"
            placeholder="Search companies"
            onSelect={(m) => router.push(`/research/new?cik=${m.cik}&ticker=${encodeURIComponent(m.ticker)}&name=${encodeURIComponent(m.name)}`)}
          />
          <div className="ml-auto flex items-center gap-0.5">
            <HistoryMenu />
            <ThemeToggle />
            <WorkspaceMenu />
          </div>
        </header>

        <main id="main" key={pathname} className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 animate-in fade-in-0 duration-300 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>

        <footer data-print="hide" className="border-t border-hairline px-4 py-4 sm:px-6 lg:px-8">
          <Disclaimer className="mx-auto max-w-[1400px]" />
        </footer>
      </div>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetHeader className="px-5 pb-2 pt-5">
            <SheetTitle>
              <Wordmark href="/dashboard" />
            </SheetTitle>
            <SheetDescription className="sr-only">Workspace navigation</SheetDescription>
          </SheetHeader>
          <div className="flex flex-1 flex-col gap-4 px-3 pb-4">
            <NavList onNavigate={() => setMobileOpen(false)} />
            <div className="mt-auto">
              <PrivacyNote />
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
