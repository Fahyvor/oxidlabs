import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const Navbar: React.FC = () => {
  const [open, setOpen] = useState(false);
  const { isAuthenticated, user, logout } = useAuth();

  return (
    <>
      <nav className="w-full fixed top-0 left-0 z-50 border-b border-stone-200 bg-[#FDFBF7]/90 backdrop-blur-md">
        <div className="w-full mx-auto px-6 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3">
            <img
              src="/elreyLogo.png"
              alt="Logo"
              className="w-5 h-5 object-contain"
            />
            <span className="font-mono text-xs font-bold tracking-[0.35em] uppercase text-stone-900">
              OXID<span className="font-light text-elrey-accent">LABS</span>
            </span>
          </Link>

          <div className="hidden md:flex items-center gap-1">
            {isAuthenticated && (
              <Link
                to="/dashboard"
                className="text-[11px] font-mono font-bold uppercase tracking-wider text-stone-600 hover:text-elrey-accent px-3 py-1.5 rounded transition"
              >
                Dashboard
              </Link>
            )}

            <Link
              to="/url-shortner"
              className="text-[11px] font-mono font-bold uppercase tracking-wider text-stone-600 hover:text-elrey-accent px-3 py-1.5 rounded transition"
            >
              URL Shortener
            </Link>

            <Link
              to="/video-downloader"
              className="text-[11px] font-mono font-bold uppercase tracking-wider text-stone-600 hover:text-elrey-accent px-3 py-1.5 rounded transition"
            >
              Video Downloader
            </Link>

            <Link
              to="/phone-numbers"
              className="text-[11px] font-mono font-bold uppercase tracking-wider text-stone-600 hover:text-elrey-accent px-3 py-1.5 rounded transition"
            >
              Numbers
            </Link>
            {isAuthenticated ? (
              <div className="flex items-center gap-3 pl-4 ml-2 border-l border-stone-200">
                <Link
                  to="/payouts"
                  className="text-[10px] font-mono font-bold px-2.5 py-1 rounded bg-[#F5F2EB] border border-stone-200 text-stone-800 hover:border-elrey-accent transition"
                >
                  ₦{(user?.nairaBalance ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </Link>
                <span className="text-[10px] font-mono text-stone-400 max-w-[130px] truncate">
                  {user?.email}
                </span>

                <button
                  onClick={logout}
                  className="text-[10px] font-mono uppercase font-bold tracking-widest text-elrey-accent hover:text-elrey-primary px-2 py-1 bg-elrey-accent/5 rounded cursor-pointer"
                >
                  [ Exit ]
                </button>
              </div>
            ) : (
              <Link
                to="/login"
                className="ml-3 text-[10px] font-mono uppercase font-bold tracking-widest bg-elrey-accent text-white hover:bg-elrey-primary px-3 py-1.5 rounded-sm transition"
              >
                Sign In
              </Link>
            )}
          </div>

          <button
            onClick={() => setOpen(true)}
            aria-label="Open menu"
            className="md:hidden flex flex-col gap-1 cursor-pointer"
          >
            <span className="w-5 h-[2px] bg-stone-900"></span>
            <span className="w-5 h-[2px] bg-stone-900"></span>
            <span className="w-5 h-[2px] bg-stone-900"></span>
          </button>
        </div>
      </nav>

      <div
        onClick={() => setOpen(false)}
        className={`fixed inset-0 bg-black/30 z-40 transition-opacity md:hidden ${open ? "opacity-100 visible" : "opacity-0 invisible"
          }`}
      />

      <div
        className={`fixed top-0 right-0 h-full w-[75%] max-w-sm bg-white z-50 shadow-lg transform transition-transform duration-300 md:hidden ${open ? "translate-x-0" : "translate-x-full"
          }`}
      >
        <div className="p-6 flex flex-col gap-5">
          <button
            onClick={() => setOpen(false)}
            className="self-end text-sm font-mono text-stone-600 cursor-pointer"
          >
            ✕
          </button>

          {isAuthenticated && (
            <Link
              to="/dashboard"
              onClick={() => setOpen(false)}
              className="font-mono text-sm uppercase tracking-widest text-stone-700"
            >
              Dashboard
            </Link>
          )}

          <Link
            to="/url-shortner"
            onClick={() => setOpen(false)}
            className="font-mono text-sm uppercase tracking-widest text-stone-700"
          >
            URL Shortener
          </Link>

          <Link
            to="/video-downloader"
            onClick={() => setOpen(false)}
            className="font-mono text-sm uppercase tracking-widest text-stone-700"
          >
            Video Downloader
          </Link>

          <Link
            to="/phone-numbers"
            onClick={() => setOpen(false)}
            className="font-mono text-sm uppercase tracking-widest text-stone-700"
          >
            Global Numbers
          </Link>

          <Link
            to="/payouts"
            onClick={() => setOpen(false)}
            className="font-mono text-sm uppercase tracking-widest text-stone-700"
          >
            Naira Payouts
          </Link>

          {isAuthenticated ? (
            <div className="border-t pt-4 flex flex-col gap-3">
              <span className="text-xs font-mono font-bold text-stone-800">
                Wallet: ₦{(user?.nairaBalance ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
              <span className="text-xs font-mono text-stone-400 break-all">
                {user?.email}
              </span>

              <button
                onClick={() => {
                  logout();
                  setOpen(false);
                }}
                className="text-[11px] font-mono uppercase font-bold tracking-widest text-elrey-accent bg-elrey-accent/5 px-3 py-1 rounded w-fit cursor-pointer"
              >
                Logout
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              onClick={() => setOpen(false)}
              className="text-[11px] font-mono uppercase font-bold tracking-widest bg-elrey-accent text-white px-4 py-2 rounded-sm w-fit"
            >
              Sign In
            </Link>
          )}
        </div>
      </div>
    </>
  );
};

export default Navbar;
