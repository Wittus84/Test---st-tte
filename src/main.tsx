import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './i18n';
import './styles.css';
import { ApiError } from './api';
import { AuthProvider, useAuth } from './auth';
import { Layout } from './components/Layout';
import { Loading } from './components/ui';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Residents } from './pages/Residents';
import { ResidentDetail } from './pages/ResidentDetail';
import { Goals } from './pages/Goals';
import { Planning } from './pages/Planning';
import { MedicationPage } from './pages/Medication';
import { Account, Staff } from './pages/Staff';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    },
  },
});

function App() {
  const { user, ready } = useAuth();
  if (!ready) return <Loading />;
  if (!user) return <Login />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="borgere" element={<Residents />} />
        <Route path="borgere/:id/*" element={<ResidentDetail />} />
        <Route path="maal" element={<Goals />} />
        <Route path="planlaegning" element={<Planning />} />
        <Route path="medicin" element={<MedicationPage />} />
        <Route path="konto" element={<Account />} />
        {user.role === 'leader' && <Route path="medarbejdere" element={<Staff />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
