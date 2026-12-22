import { Navigate, Route, Routes } from 'react-router-dom';
import { PageShell } from './components/layout/PageShell';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { ConsultationRoomPage } from './pages/ConsultationRoomPage';
import { DoctorDashboardPage } from './pages/DoctorDashboardPage';
import { DoctorsPage } from './pages/DoctorsPage';
import { FamilyPage } from './pages/FamilyPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { MyConsultationsPage } from './pages/MyConsultationsPage';
import { PreConsultSafetyPage } from './pages/PreConsultSafetyPage';
import { UpcomingPhasePage } from './pages/UpcomingPhasePage';

export default function App() {
  return (
    <PageShell>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/doctors" element={<DoctorsPage />} />
        <Route path="/book/:doctorId" element={<PreConsultSafetyPage />} />
        <Route path="/consultations" element={<MyConsultationsPage />} />
        <Route path="/consultations/:id" element={<ConsultationRoomPage />} />
        <Route path="/doctor" element={<DoctorDashboardPage />} />
        <Route
          path="/medicines"
          element={
            <UpcomingPhasePage
              titleKey="upcoming.medicinesTitle"
              descKey="upcoming.medicinesDesc"
            />
          }
        />
        <Route
          path="/scan"
          element={
            <UpcomingPhasePage
              titleKey="upcoming.scanTitle"
              descKey="upcoming.scanDesc"
            />
          }
        />
        <Route path="/family" element={<FamilyPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/admin" element={<AdminDashboardPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </PageShell>
  );
}
