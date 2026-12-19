import React from "react";
import { Link } from "react-router-dom";

const NotFound: React.FC = () => {
  return (
    <div className="flex flex-col items-center justify-center h-screen text-center px-6">
      <h1 className="text-9xl font-black text-gray-200 relative">
        404
        <span className="absolute inset-0 flex items-center justify-center text-4xl text-elrey-accent mt-2">
          Oops!
        </span>
      </h1>

      <div className="max-w-md mt-8">
        <h2 className="text-2xl font-bold text-gray-800 mb-4">
          Page Not Found
        </h2>
        <p className="text-gray-500 mb-10 leading-relaxed">
          The link you followed might be broken, or the page may have been
          removed.
        </p>

        <Link
          to="/"
          className="inline-flex items-center justify-center px-8 py-4 bg-elrey-accent text-white font-bold rounded-sm hover:bg-elrey-primary transition-all duration-300"
        >
          Return Home
        </Link>
      </div>
    </div>
  );
};

export default NotFound;
