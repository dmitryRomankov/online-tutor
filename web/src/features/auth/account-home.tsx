'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ClipboardList,
  History,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Users,
} from 'lucide-react';
import { ClassroomShellContext } from '@/features/classroom/classroom-shell';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { Spinner } from '@/components/ui/spinner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { authErrorMessage, dashboardPath } from './api';
import type { ProfileRole } from './api';
import { ConnectionsPanel } from '@/features/connections/connections-panel';
import { useAuth } from './auth-provider';
import { AuthErrorNotice } from './auth-feedback';
import authStyles from './auth.module.css';
import styles from './dashboard-shell.module.css';

function SidebarLink({ onClick, ...props }: React.ComponentProps<typeof Link>) {
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <Link
      {...props}
      onClick={(event) => {
        onClick?.(event);
        if (
          isMobile &&
          event.button === 0 &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey
        )
          setOpenMobile(false);
      }}
    />
  );
}

export function AccountHome({
  role,
  view = 'dashboard',
  children,
  back,
}: {
  role: ProfileRole;
  view?:
    | 'dashboard'
    | 'students'
    | 'tasks'
    | 'lessons'
    | 'session'
    | 'schedule'
    | 'homework'
    | 'history';
  children?: React.ReactNode;
  back?: { href: string; label: string };
}) {
  const auth = useAuth();
  const router = useRouter();
  const hadSession = useRef(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const [failure, setFailure] = useState('');
  const [classroomActive, setClassroomActive] = useState(false);
  const setClassroomMode = useCallback((active: boolean) => {
    setClassroomActive(active);
    setSidebarOpen(!active);
  }, []);
  const [unsaved, setUnsaved] = useState(false);
  const [exit, setExit] = useState<(() => void) | null>(null);
  const confirmedExit = useRef(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!classroomActive) return;
    const unload = (event: BeforeUnloadEvent) => {
      if (confirmedExit.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    // Browsers can decline to make a traversal cancellable.
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    const traverse = (event: Event) => {
      const attempt = event as Event & {
        navigationType: string;
        destination: { sameDocument: boolean; key: string };
      };
      if (
        confirmedExit.current ||
        !attempt.cancelable ||
        attempt.navigationType !== 'traverse' ||
        !attempt.destination.sameDocument
      )
        return;
      attempt.preventDefault();
      const history = navigation as EventTarget & { traverseTo: (key: string) => void };
      setExit(() => () => history.traverseTo(attempt.destination.key));
    };
    window.addEventListener('beforeunload', unload);
    navigation?.addEventListener('navigate', traverse);
    return () => {
      window.removeEventListener('beforeunload', unload);
      navigation?.removeEventListener('navigate', traverse);
      confirmedExit.current = false;
    };
  }, [classroomActive]);

  useEffect(() => {
    if (auth.user) {
      hadSession.current = true;
      if (auth.user.role !== role) router.replace(dashboardPath(auth.user.role));
    } else if (!auth.checking && !auth.error && !leaving) {
      router.replace(hadSession.current ? '/sign-in?reason=session-expired' : '/sign-in');
    }
  }, [auth.user, auth.checking, auth.error, role, router, leaving]);

  async function logout() {
    setLeaving(true);
    setFailure('');
    try {
      await auth.logout();
      router.replace('/sign-in?reason=signed-out');
    } catch (error) {
      confirmedExit.current = false;
      setFailure(authErrorMessage(error));
      setLeaving(false);
    }
  }

  function requestLogout() {
    if (classroomActive) setExit(() => () => void logout());
    else void logout();
  }

  if (auth.error)
    return (
      <main className="auth-shell p-12 min-h-[100svh] phone:p-4 phone:bg-card">
        <section className={authStyles.card}>
          <h1 className={authStyles.heading}>Could not verify your session</h1>
          <p className="mt-3 mb-5 text-[14px]">{authErrorMessage(auth.error)}</p>
          <Button className="mr-3" onClick={auth.refresh}>
            Try again
          </Button>
          <Button variant="outline" className="mr-3" asChild>
            <Link href="/sign-in">Sign in</Link>
          </Button>
        </section>
      </main>
    );
  if (!auth.user || auth.user.role !== role)
    return (
      <main
        className="session-loading min-h-[100svh] flex items-center justify-center gap-3 text-[14px]"
        role="status"
      >
        <Spinner className="size-5" aria-hidden="true" />
      </main>
    );

  const isTutor = role === 'TUTOR';
  const profile = isTutor ? 'Tutor' : 'Student';
  const hasCustomView =
    view === 'tasks' ||
    view === 'lessons' ||
    view === 'session' ||
    view === 'schedule' ||
    view === 'homework' ||
    view === 'history';
  const viewTitle = {
    dashboard: 'Dashboard',
    students: 'Students',
    tasks: 'Task library',
    lessons: 'Lesson library',
    session: isTutor ? 'Classroom preparation' : 'Session status',
    schedule: 'Lesson schedule',
    homework: 'Homework',
    history: 'Lesson history',
  }[view];
  const home = dashboardPath(role);
  const navigation = [
    { view: 'dashboard', label: 'Dashboard', href: home, icon: LayoutDashboard },
    ...(isTutor
      ? [
          { view: 'students', label: 'Students', href: '/tutor/students', icon: Users },
          { view: 'tasks', label: 'Tasks', href: '/tutor/tasks', icon: ListTodo },
          { view: 'lessons', label: 'Lessons', href: '/tutor/lessons', icon: BookOpen },
        ]
      : []),
    { view: 'homework', label: 'Homework', href: `${home}/homework`, icon: ClipboardList },
    { view: 'history', label: 'Lesson History', href: `${home}/history`, icon: History },
  ];

  const backLink =
    back ?? (view === 'students' ? { href: home, label: 'Back to dashboard' } : undefined);
  const navigationItems = (
    <SidebarContent role="navigation" aria-label="Main navigation">
      <SidebarGroup>
        <SidebarMenu>
          {navigation.map(({ href, label, icon: Icon, view: itemView }) => (
            <SidebarMenuItem key={href}>
              <SidebarMenuButton asChild isActive={view === itemView}>
                <SidebarLink
                  href={href}
                  aria-current={view === itemView ? 'page' : undefined}
                  className="max-md:min-h-11"
                >
                  <Icon aria-hidden="true" data-icon="inline-start" />
                  <span>{label}</span>
                </SidebarLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroup>
    </SidebarContent>
  );

  return (
    <SidebarProvider
      open={sidebarOpen}
      onOpenChange={setSidebarOpen}
      onClickCapture={(event) => {
        if (
          !classroomActive ||
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]');
        if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self'))
          return;
        const destination = new URL(link.href);
        if (destination.origin !== location.origin || destination.pathname === location.pathname)
          return;
        event.preventDefault();
        setExit(
          () => () => router.push(destination.pathname + destination.search + destination.hash)
        );
      }}
      className={cn(
        styles.sheet,
        'w-auto overflow-hidden',
        hasCustomView ? 'bg-background' : 'bg-card'
      )}
      style={{ '--sidebar-width': '228px' } as React.CSSProperties}
    >
      <Sidebar
        collapsible="offcanvas"
        className="account-sidebar"
        onMobileCloseAutoFocus={(event) => {
          if (!exit) {
            event.preventDefault();
            menuTrigger.current?.focus();
          }
        }}
      >
        <SidebarHeader className="px-4 pt-6">
          <SidebarLink className={authStyles.brand} href={home}>
            Online Tutor
          </SidebarLink>
          <p className="text-xs text-muted-foreground">{profile} workspace</p>
        </SidebarHeader>
        {navigationItems}
        <SidebarFooter className="px-4 pb-6">
          <div className="flex min-w-0 items-center gap-2.5 px-2 py-2">
            <span
              className="account-initial flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
              aria-hidden="true"
            >
              {auth.user.name.slice(0, 1).toUpperCase()}
            </span>
            <div className={styles.sidebarIdentity}>
              <strong>
                {auth.user.name} {auth.user.lastname}
              </strong>
              <span>{profile}</span>
            </div>
          </div>
          <Button
            variant="ghost"
            className="hidden md:inline-flex"
            onClick={requestLogout}
            disabled={leaving}
          >
            <LogOut size={16} />
            {leaving ? 'Signing out…' : 'Sign out'}
          </Button>
        </SidebarFooter>
      </Sidebar>
      <main className="account-main min-w-0 flex-1 overflow-y-auto">
        <header
          className={`${styles.topbar} min-h-12 px-6 py-2 text-[12px] text-muted-foreground phone:min-h-19 phone:p-4`}
        >
          <SidebarTrigger
            ref={menuTrigger}
            className="size-11 shrink-0"
            aria-label="Toggle sidebar"
          />
          <span className="desktop-context phone:hidden">
            {profile} workspace / {viewTitle}
          </span>
          <Link
            className={`${authStyles.brand} ml-3 hidden min-w-0 flex-1 truncate phone:block`}
            href={dashboardPath(role)}
          >
            Online Tutor
          </Link>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                disabled={leaving}
                className="account-menu-trigger max-w-60 phone:min-h-11 phone:max-w-24 phone:shrink-0"
                aria-label="Account menu"
              >
                <span className="truncate">
                  {hasCustomView ? 'Account' : `${auth.user.name} ${auth.user.lastname}`}
                </span>
                <ChevronDown size={15} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>{profile} · profile type is fixed</DropdownMenuLabel>
              {isTutor && (
                <DropdownMenuItem asChild>
                  <Link href="/tutor/tasks">Task library</Link>
                </DropdownMenuItem>
              )}
              {isTutor && (
                <DropdownMenuItem asChild>
                  <Link href="/tutor/lessons">Lesson library</Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem asChild>
                <Link href={`/${isTutor ? 'tutor' : 'student'}/homework`}>Homework</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`${home}/history`}>Lesson History</Link>
              </DropdownMenuItem>
              <DropdownMenuItem disabled={leaving} onSelect={requestLogout}>
                <LogOut size={16} />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <section className="p-6 phone:p-4">
          {backLink && (
            <Button asChild variant="link" className="mb-3 px-0 phone:min-h-11">
              <Link href={backLink.href}>
                <ArrowLeft data-icon="inline-start" aria-hidden="true" />
                {backLink.label}
              </Link>
            </Button>
          )}
          {!hasCustomView && (
            <>
              <h1 className={authStyles.heading}>{viewTitle}</h1>
              <p className={authStyles.description}>{profile} workspace</p>
            </>
          )}
          {failure && (
            <AuthErrorNotice title="Could not sign out">
              <p>{failure}</p>
              <p>Please try signing out again.</p>
            </AuthErrorNotice>
          )}
          {!hasCustomView && (
            <ConnectionsPanel key={`${auth.user.id}:${view}`} manage={view === 'students'} />
          )}
          {/* {view === 'dashboard' && (
            <div className={styles.welcome}>
              <h2>Your account is ready</h2>
              <p>
                Signed in as{' '}
                <strong>
                  {auth.user.name} {auth.user.lastname}
                </strong>
                . <span>{auth.user.email}</span>
              </p>
              <p>
                Your profile type is <strong>{profile}</strong> and cannot be changed.
              </p>
            </div>
          )} */}
          <ClassroomShellContext.Provider value={{ setActive: setClassroomMode, setUnsaved }}>
            {children}
          </ClassroomShellContext.Provider>
        </section>
      </main>
      <AlertDialog
        open={classroomActive && exit !== null}
        onOpenChange={(open) => {
          if (!open) setExit(null);
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            if (document.activeElement === document.body && !confirmedExit.current) {
              event.preventDefault();
              menuTrigger.current?.focus();
            }
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Leave this lesson?</AlertDialogTitle>
            <AlertDialogDescription>
              You’ll disconnect from the call. The lesson will stay open, and you can rejoin.
              {unsaved && ' Some answers are still unsaved.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay in lesson</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                confirmedExit.current = true;
                exit?.();
              }}
            >
              Leave lesson
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SidebarProvider>
  );
}
