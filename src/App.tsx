import { lazy, Suspense, useEffect } from "react";
import { Navigate, NavLink, Route, Routes, useLocation } from "react-router";
import { ChartIcon, ListIcon, PulseIcon, ScaleIcon } from "./components/Icons.js";
import { Loading, Problem } from "./components/ui.js";
import { useMe } from "./lib/queries.js";
import { AddMeal } from "./screens/AddMeal.js";
import { DayScreen, Today } from "./screens/Day.js";
import { History } from "./screens/History.js";
import { Login } from "./screens/Login.js";
import { Review } from "./screens/Review.js";
import { Setup } from "./screens/Setup.js";

const Weight = lazy(() => import("./screens/Weight.js"));
const Progress = lazy(() => import("./screens/Progress.js"));
const Settings = lazy(() => import("./screens/Settings.js"));

const TABS = [
  { to: "/", label: "Today", Icon: PulseIcon },
  { to: "/weight", label: "Weight", Icon: ScaleIcon },
  { to: "/progress", label: "Progress", Icon: ChartIcon },
  { to: "/history", label: "History", Icon: ListIcon },
];

function Tabs() {
  const { pathname } = useLocation();
  if (!TABS.some((t) => t.to === pathname)) return null;
  return (
    <nav className="tabs" aria-label="Main">
      {TABS.map(({ to, label, Icon }) => <NavLink key={to} to={to} end><Icon />{label}</NavLink>)}
    </nav>
  );
}

export function App() {
  const me = useMe();
  const { pathname } = useLocation();
  // Braces matter: scrollTo returns a promise in new browsers, and React would call it.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  if (me.isPending) return <div className="board min-h-dvh" />;
  if (me.isError) return <div className="pt-[var(--top)]"><Problem error={me.error} retry={() => void me.refetch()} /></div>;
  if (!me.data) return <Login />;
  if (!me.data.hasProfile) return <Setup />;
  return (
    <>
      <Suspense fallback={<><div className="board h-24" /><Loading /></>}>
        <Routes>
          <Route path="/" element={<Today />} />
          <Route path="/day/:date" element={<DayScreen />} />
          <Route path="/add" element={<AddMeal />} />
          <Route path="/meal/new" element={<Review />} />
          <Route path="/meal/:id" element={<Review />} />
          <Route path="/weight" element={<Weight />} />
          <Route path="/progress" element={<Progress />} />
          <Route path="/history" element={<History />} />
          <Route path="/settings/*" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <Tabs />
    </>
  );
}
