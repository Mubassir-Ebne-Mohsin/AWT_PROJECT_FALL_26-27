"use client";

import { confirmDraftNavigation } from "@/lib/draft-navigation";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ReactNode, Suspense, useCallback, useEffect, useMemo, useRef } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { AiPanel } from "@/components/shell/ai-panel";
import { CommandPalette } from "@/components/shell/command-palette";
import { ReportDialog } from "@/components/support/report-dialog";
import { HelpDrawer } from "@/components/shell/help-drawer";
import { ShortcutsSheet } from "@/components/shell/shortcuts-sheet";
import { TopBar } from "@/components/shell/top-bar";
import { useUi } from "@/components/shell/ui-provider";
import { SessionModal } from "@/components/system/session-modal";
import { SystemScreen } from "@/components/system/system-screen";
import { isProtected, resolveRoute } from "@/lib/routes";

// Bundled only outside production, so the dev switcher cannot ship.
const DevSwitcher =
  process.env.NODE_ENV !== "production"
    ? dynamic(() => import("@/components/shell/dev-switcher"), { ssr: false })
    : () => null;

const isTyping = (el: Element | null) =>
  !!el &&
  (el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT" ||
    (el as HTMLElement).isContentEditable);

/** Sends signed-out visitors of protected routes to /login, remembering where they were. */
function AuthGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const router = useRouter();
  const { status } = useAuth();
  const { route } = resolveRoute(pathname);
  const guarded = isProtected(route);

  useEffect(() => {
    if (guarded && status === "anon") {
      const next = pathname + (search ? `?${search}` : "");
      router.replace(`/login?next=${encodeURIComponent(next)}`);
    }
  }, [guarded, status, pathname, search, router]);

  if (guarded && status !== "authed") {
    return (
      <div className="page" role="status" aria-live="polite">
        <p className="muted">Checking your session…</p>
      </div>
    );
  }
  return <>{children}</>;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { ui, setUI, closeSystem } = useUi();
  const { status, user } = useAuth();
  const resolved = useMemo(() => resolveRoute(pathname), [pathname]);
  const mainRef = useRef<HTMLElement | null>(null);
  const stateRef = useRef({ ui, status, pathname });
  useEffect(() => {
    stateRef.current = { ui, status, pathname };
  });

  const focusMainIfSafe = useCallback((onlyWhenDroppedToBody: boolean) => {
    const main = mainRef.current;
    if (!main) return;
    const u = stateRef.current.ui;
    if (u.palette || u.shortcuts || u.feedback || u.system === "session") return;
    const active = document.activeElement;
    if (onlyWhenDroppedToBody) {
      if (active && active !== document.body && active !== document.documentElement) return;
    } else {
      if (active && active !== document.body && active !== document.documentElement && main.contains(active)) return;
      if (typeof window !== "undefined" && window.location.hash.length > 1) {
        try {
          const hashTarget = document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
          if (hashTarget && active === hashTarget) return;
        } catch {
          // Ignore malformed hash fragments.
        }
      }
    }
    main.focus({ preventScroll: true });
  }, []);

  // An error screen belongs to the page that raised it. Once the person navigates anywhere else (a menu link, Log in, Back), it must not
  // stay on top of the new page: it used to cover the login form with a "belongs to another account" message. "Waking up" and the
  // session dialog are left alone, because they have their own way out.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    const open = stateRef.current.ui.system;
    if (open === "403" || open === "404" || open === "500" || open === "ratelimited") closeSystem();
    focusMainIfSafe(false);
    if (typeof requestAnimationFrame !== "function") return;
    const raf = requestAnimationFrame(() => focusMainIfSafe(true));
    return () => cancelAnimationFrame(raf);
  }, [pathname, closeSystem, focusMainIfSafe]);

  // Restore focus to #main if browser Back/Forward drops focus onto <body>.
  useEffect(() => {
    let pendingRaf: number | null = null;
    let pendingTimer: ReturnType<typeof setTimeout> | null = null;
    const onPopState = () => {
      if (typeof requestAnimationFrame === "function") {
        if (pendingRaf !== null) cancelAnimationFrame(pendingRaf);
        pendingRaf = requestAnimationFrame(() => {
          pendingRaf = null;
          focusMainIfSafe(true);
        });
      } else {
        if (pendingTimer !== null) clearTimeout(pendingTimer);
        pendingTimer = setTimeout(() => {
          pendingTimer = null;
          focusMainIfSafe(true);
        }, 0);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      if (pendingRaf !== null) cancelAnimationFrame(pendingRaf);
      if (pendingTimer !== null) clearTimeout(pendingTimer);
    };
  }, [focusMainIfSafe]);

  // Close transient UI whenever the route changes.
  useEffect(() => {
    setUI({ navMenu: false, userMenu: false, palette: false });
  }, [pathname, setUI]);

  useEffect(() => {
    let gAt = 0;
    const onKey = (e: KeyboardEvent) => {
      const { ui: u, status: st } = stateRef.current;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key;
      if (mod && k.toLowerCase() === "k") {
        e.preventDefault();
        setUI({ palette: !u.palette });
        return;
      }
      if (process.env.NODE_ENV !== "production" && mod && e.shiftKey && k.toLowerCase() === "d") {
        e.preventDefault();
        setUI({ dev: !u.dev });
        return;
      }
      if (k === "Escape") {
        // Modals handle their own Escape; this closes the non-modal layers.
        if (u.palette || u.shortcuts || u.feedback) return;
        if (u.userMenu || u.navMenu || u.dev) setUI({ userMenu: false, navMenu: false, dev: false });
        else if (u.ai || u.help) setUI({ ai: null, help: false });
        return;
      }
      if (isTyping(document.activeElement) || mod || e.altKey) return;
      if (u.palette || u.shortcuts || u.feedback || u.system === "session") return;
      if (k === "?") {
        setUI({ shortcuts: true });
        return;
      }
      if (k === ".") {
        if (st !== "loading") setUI({ ai: u.ai === "chat" ? null : "chat", help: false });
        return;
      }
      if (gAt && Date.now() - gAt < 1200) {
        gAt = 0;
        if (k === "d" && confirmDraftNavigation("/dashboard")) router.push("/dashboard");
        else if (k === "n" && confirmDraftNavigation("/new")) router.push("/new");
        return;
      }
      if (k === "g") gAt = Date.now();
    };
    const onDown = (e: MouseEvent) => {
      const { ui: u } = stateRef.current;
      const target = e.target as Element;
      if ((u.userMenu || u.navMenu) && !target.closest(".menu-wrap")) setUI({ userMenu: false, navMenu: false });
      if (u.dev && !target.closest(".devmenu")) setUI({ dev: false });
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [router, setUI]);

  // The public introduction remains usable when a stale session cannot reach the API.
  const showSystem = ui.system && ui.system !== "session" && (pathname !== "/" || ui.systemFromDev);

  return (
    <div className={pathname === "/" ? "shell sf-landing-shell" : pathname.startsWith("/region-lab") ? "shell rl-app-shell" : "shell"}>
      {/* React 19 hoists this into <head>; it survives client navigations, unlike a document.title write. */}
      <title>{`${showSystem && ui.system === "404" ? "Page not found" : resolved.title} · StressForge`}</title>
      {pathname !== "/" && !pathname.startsWith("/region-lab") && <TopBar pathname={pathname} />}
      <main ref={mainRef} className={pathname === "/" ? "main sf-landing-main" : "main"} id="main" tabIndex={-1}>
        {showSystem ? (
          <SystemScreen key={`sys-${ui.system}`} kind={ui.system!} fromDev={ui.systemFromDev} />
        ) : pathname === "/" ? children : (
          <Suspense fallback={null}>
            <AuthGate>{children}</AuthGate>
          </Suspense>
        )}
      </main>
      {status !== "loading" && <AiPanel key={user?.id ?? "offline-guest"} signedIn={status === "authed" && !!user} />}
      {ui.help && !ui.ai && <HelpDrawer resolved={resolved} />}
      {ui.palette && <CommandPalette />}
      {ui.shortcuts && <ShortcutsSheet />}
      {ui.feedback && <ReportDialog path={pathname} />}
      {ui.system === "session" && pathname !== "/" && <SessionModal />}
      <DevSwitcher />
    </div>
  );
}
