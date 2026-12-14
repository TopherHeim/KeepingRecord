import React from 'react';

interface VisitorBannerProps {
    onSignUp: () => void;
}

// Explains the app to logged-out visitors, who otherwise land straight on
// someone else's collection
const VisitorBanner: React.FC<VisitorBannerProps> = ({ onSignUp }) => (
    <div className="max-w-7xl mx-auto px-6 pt-6">
        <div className="bg-[#FDF6E3] bg-clip-padding border-2 border-[#5e3f28] rounded-[14px] shadow-[4px_4px_0px_0px_rgba(94,63,40,0.8)] p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div>
                <h2 className="text-xl font-black tracking-tight text-[#3e2b1c]">Track your vinyl collection for free</h2>
                <p className="text-sm text-[#8B5E3C] mt-1">
                    Scan a barcode or import your Discogs collection to get started. Build a wishlist, compare collections with friends, and share your shelf with a link.
                </p>
            </div>
            <button
                type="button"
                onClick={onSignUp}
                className="flex-shrink-0 bg-[#D2691E] hover:bg-[#A0522D] text-white font-bold text-[15px] py-3 px-4 md:px-6 rounded-[10px] border-2 border-[#5e3f28] shadow-[2px_2px_0px_0px_rgba(94,63,40,1)] transition-colors"
            >
                Start your collection — free
            </button>
        </div>
    </div>
);

export default VisitorBanner;
