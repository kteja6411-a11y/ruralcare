import { Navigate, Route, Routes } from 'react-router-dom';
import { PageShell } from './components/layout/PageShell';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { CartCheckoutPage } from './pages/CartCheckoutPage';
import { ConsultationRoomPage } from './pages/ConsultationRoomPage';
import { DoctorDashboardPage } from './pages/DoctorDashboardPage';
import { DoctorsPage } from './pages/DoctorsPage';
import { FamilyPage } from './pages/FamilyPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { MedicinesPage } from './pages/MedicinesPage';
import { MyConsultationsPage } from './pages/MyConsultationsPage';
import { MyOrdersPage } from './pages/MyOrdersPage';
import { OrderDetailPage } from './pages/OrderDetailPage';
import { PharmacistDashboardPage } from './pages/PharmacistDashboardPage';
import { PrescribePage } from './pages/PrescribePage';
import { PrescriptionPage } from './pages/PrescriptionPage';
import { PreConsultSafetyPage } from './pages/PreConsultSafetyPage';
import { RiderDashboardPage } from './pages/RiderDashboardPage';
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
        <Route path="/consultations/:id/prescribe" element={<PrescribePage />} />
        <Route path="/prescriptions/:id" element={<PrescriptionPage />} />
        <Route path="/doctor" element={<DoctorDashboardPage />} />
        <Route path="/pharmacist" element={<PharmacistDashboardPage />} />
        <Route path="/rider" element={<RiderDashboardPage />} />
        <Route path="/medicines" element={<MedicinesPage />} />
        <Route path="/cart" element={<CartCheckoutPage />} />
        <Route path="/orders" element={<MyOrdersPage />} />
        <Route path="/orders/:id" element={<OrderDetailPage />} />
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
