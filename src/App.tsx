import React from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import { SleekToast } from "sleek-toast";

import { AuthProvider } from "./context/AuthContext";
import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import ProtectedRoute from "./components/ProtectedRoute";

import Home from "./pages/Home";
import Login from "./pages/Login";
import AuthSuccess from "./pages/AuthSuccess";
import Dashboard from "./pages/Dashboard";
import VideoDownloader from "./pages/VideoDownloader";
import URLShortner from "./pages/URLShortner";
import PhoneNumbers from "./pages/PhoneNumbers";
import PhonePaymentCallback from "./pages/PhonePaymentCallback";
import NairaPayouts from "./pages/NairaPayouts";
import RedirectHandler from "./pages/RedirectHandler";
import NotFound from "./pages/NotFound";

const App: React.FC = () => {
  return (
    <AuthProvider>
      <Router>
        <div className="min-h-screen flex flex-col bg-[#FDFBF7] text-stone-900">
          <SleekToast />
          <Navbar />

          <main className="flex-grow pt-16">
            <Routes>
              {/* public */}
              <Route path="/" element={<Home />} />
              <Route path="/login" element={<Login />} />
              <Route path="/success" element={<AuthSuccess />} />

              {/* protected */}
              <Route element={<ProtectedRoute />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/video-downloader" element={<VideoDownloader />} />
                <Route path="/url-shortner" element={<URLShortner />} />
                <Route path="/url-shortener" element={<URLShortner />} />
                <Route path="/phone-numbers" element={<PhoneNumbers />} />
                <Route
                  path="/phone-numbers/payment/callback"
                  element={<PhonePaymentCallback />}
                />
                <Route path="/payouts" element={<NairaPayouts />} />
              </Route>

              {/* redirect system */}
              <Route path="/:id" element={<RedirectHandler />} />

              {/* fallback */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </main>

          <Footer />
        </div>
      </Router>
    </AuthProvider>
  );
};

export default App;
