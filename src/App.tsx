import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { PublicLayout } from './components/PublicLayout';
import { LiveScoreboardPage } from './pages/public/LiveScoreboardPage';
import { MatchDetailPage } from './pages/public/MatchDetailPage';
import { MatchesPage } from './pages/public/MatchesPage';
import { TeamsPage } from './pages/public/TeamsPage';

const BookSlotPage = lazy(() =>
  import('./pages/public/BookSlotPage').then((m) => ({ default: m.BookSlotPage }))
);
const AdminLayout = lazy(() =>
  import('./components/AdminLayout').then((m) => ({ default: m.AdminLayout }))
);
const AdminLoginPage = lazy(() =>
  import('./pages/admin/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage }))
);
const AdminMatchesPage = lazy(() =>
  import('./pages/admin/AdminMatchesPage').then((m) => ({ default: m.AdminMatchesPage }))
);
const AdminTeamsPage = lazy(() =>
  import('./pages/admin/AdminTeamsPage').then((m) => ({ default: m.AdminTeamsPage }))
);
const AdminBookingsPage = lazy(() =>
  import('./pages/admin/AdminBookingsPage').then((m) => ({ default: m.AdminBookingsPage }))
);
const AdminManagePage = lazy(() =>
  import('./pages/admin/AdminManagePage').then((m) => ({ default: m.AdminManagePage }))
);
const LiveScorerPage = lazy(() =>
  import('./pages/admin/LiveScorerPage').then((m) => ({ default: m.LiveScorerPage }))
);

function RouteFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#070D0A] text-xs text-slate-400">
      Loading...
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          {/* Public Booking Homepage & Occasional Tournament Scoreboard */}
          <Route element={<PublicLayout />}>
            <Route path="/" element={<BookSlotPage />} />
            <Route path="/book" element={<Navigate to="/" replace />} />
            <Route path="/slots" element={<Navigate to="/" replace />} />
            <Route path="/scores" element={<LiveScoreboardPage />} />
            <Route path="/matches" element={<MatchesPage />} />
            <Route path="/matches/:id" element={<MatchDetailPage />} />
            <Route path="/teams" element={<TeamsPage />} />
          </Route>

          {/* Admin Auth & Protected Console (Booking Approvals first, Score Admin secondary) */}
          <Route path="/admin/login" element={<AdminLoginPage />} />
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<AdminBookingsPage />} />
            <Route path="bookings" element={<Navigate to="/admin" replace />} />
            <Route path="matches" element={<AdminMatchesPage />} />
            <Route path="teams" element={<AdminTeamsPage />} />
            <Route path="score/:id" element={<LiveScorerPage />} />
            <Route path="admins" element={<AdminManagePage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
