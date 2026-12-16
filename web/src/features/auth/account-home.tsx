'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ClipboardList,
  History,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Menu,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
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
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [failure, setFailure] = useState('');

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
      setFailure(authErrorMessage(error));
      setLeaving(false);
    }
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
  const renderNavigation = (mobile: boolean) => (
    <SidebarContent role="navigation" aria-label="Main navigation">
      <SidebarGroup>
        <SidebarMenu>
          {navigation.map(({ href, label, icon: Icon, view: itemView }) => (
            <SidebarMenuItem key={href}>
              <SidebarMenuButton asChild isActive={view === itemView}>
                <Link
                  href={href}
                  onClick={mobile ? () => setNavigationOpen(false) : undefined}
                  aria-current={view === itemView ? 'page' : undefined}
                  className={mobile ? 'min-h-11' : undefined}
                >
                  <Icon aria-hidden="true" data-icon="inline-start" />
                  <span>{label}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroup>
    </SidebarContent>
  );

  return (
    <SidebarProvider
      className={cn(
        styles.sheet,
        'w-auto overflow-hidden',
        hasCustomView ? 'bg-background' : 'bg-card'
      )}
      style={{ '--sidebar-width': '228px' } as React.CSSProperties}
    >
      <Sidebar
        collapsible="none"
        className="account-sidebar shrink-0 border-r border-sidebar-border phone:hidden"
      >
        <SidebarHeader className="px-4 pt-6">
          <Link className={authStyles.brand} href={home}>
            Online Tutor
          </Link>
          <p className="text-xs text-muted-foreground">{profile} workspace</p>
        </SidebarHeader>
        {renderNavigation(false)}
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
          <Button variant="ghost" onClick={logout} disabled={leaving}>
            <LogOut size={16} />
            {leaving ? 'Signing out…' : 'Sign out'}
          </Button>
        </SidebarFooter>
      </Sidebar>
      <main className="account-main min-w-0 flex-1 overflow-y-auto">
        <header
          className={`${styles.topbar} min-h-12 px-6 py-2 text-[12px] text-muted-foreground phone:min-h-19 phone:p-4`}
        >
          <Sheet open={navigationOpen} onOpenChange={setNavigationOpen}>
            <SheetTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="hidden shrink-0 phone:inline-flex phone:size-11"
                aria-label="Open navigation"
              >
                <Menu aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="max-w-[calc(100%-3.5rem)] overflow-y-auto">
              <SheetHeader>
                <SheetTitle>Navigation</SheetTitle>
                <SheetDescription>{profile} workspace</SheetDescription>
              </SheetHeader>
              {renderNavigation(true)}
            </SheetContent>
          </Sheet>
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
              <DropdownMenuItem
                disabled={leaving}
                onSelect={() => {
                  void logout();
                }}
              >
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
          {view === 'dashboard' && (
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
          )}
          {children}
          {!hasCustomView && (
            <ConnectionsPanel key={`${auth.user.id}:${view}`} manage={view === 'students'} />
          )}
        </section>
      </main>
    </SidebarProvider>
  );
}
