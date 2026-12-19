import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="w-full mx-auto px-6 py-12 space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-stone-200 pb-6">
        <div>
          <p className="text-[10px] font-mono uppercase tracking-[0.25em] text-elrey-accent font-bold">
            // OXIDLABS CONSOLE
          </p>
          <h1 className="text-2xl sm:text-3xl font-light text-stone-900 mt-1">
            Welcome back,{" "}
            <span className="font-semibold">{user?.name || user?.email}</span>
          </h1>
        </div>
        <div
          onClick={() => navigate("/payouts")}
          className="cursor-pointer bg-[#F5F2EB] border border-stone-200 hover:border-elrey-accent px-4 py-2.5 rounded transition"
        >
          <p className="text-[10px] font-mono uppercase tracking-widest text-stone-500">
            Naira Wallet Balance
          </p>
          <p className="text-lg font-mono font-bold text-stone-900">
            ₦{(user?.nairaBalance ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </p>
        </div>
      </div>

      {/* SERVICES */}
      <div className="grid md:grid-cols-2 gap-6">
        <div
          onClick={() => navigate("/phone-numbers")}
          className="cursor-pointer border border-stone-200 p-6 rounded-md bg-[#F5F2EB]/60 hover:border-elrey-accent transition"
        >
          <div className="flex justify-between items-center">
            <h2 className="text-xs font-mono font-bold text-elrey-accent tracking-widest">
              GLOBAL PHONE NUMBERS (TELNYX)
            </h2>
            <span className="text-[10px] font-mono uppercase bg-white border border-stone-200 px-2 py-0.5 rounded text-stone-600">
              NEW
            </span>
          </div>
          <p className="text-xs text-stone-600 mt-2 leading-relaxed">
            Search available local, toll-free, and mobile numbers worldwide,
            verify regulatory compliance, and buy in Naira via Bachs.
          </p>
        </div>

        <div
          onClick={() => navigate("/payouts")}
          className="cursor-pointer border border-stone-200 p-6 rounded-md bg-[#F5F2EB]/60 hover:border-elrey-accent transition"
        >
          <div className="flex justify-between items-center">
            <h2 className="text-xs font-mono font-bold text-elrey-accent tracking-widest">
              NAIRA BANK DETAILS & PAYOUTS (BACHS)
            </h2>
            <span className="text-[10px] font-mono uppercase bg-white border border-stone-200 px-2 py-0.5 rounded text-stone-600">
              NGN
            </span>
          </div>
          <p className="text-xs text-stone-600 mt-2 leading-relaxed">
            Verify Nigerian bank accounts, fund your Naira wallet with Bachs
            Checkout, and trigger instant NGN payouts.
          </p>
        </div>

        <div
          onClick={() => navigate("/url-shortner")}
          className="cursor-pointer border border-stone-200 p-6 rounded-md bg-[#F5F2EB]/40 hover:border-elrey-accent transition"
        >
          <h2 className="text-xs font-mono font-bold text-elrey-accent tracking-widest">
            URL SHORTENER
          </h2>
          <p className="text-xs text-stone-500 mt-2">
            Create and manage shortened links
          </p>
        </div>

        <div
          onClick={() => navigate("/video-downloader")}
          className="cursor-pointer border border-stone-200 p-6 rounded-md bg-[#F5F2EB]/40 hover:border-elrey-accent transition"
        >
          <h2 className="text-xs font-mono font-bold text-elrey-accent tracking-widest">
            VIDEO DOWNLOADER
          </h2>
          <p className="text-xs text-stone-500 mt-2">
            Extract and download video or audio streams
          </p>
        </div>
      </div>
    </div>
  );
}
