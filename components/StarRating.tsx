import React, { useState } from 'react';
import { Star } from 'lucide-react';

interface StarRatingProps {
    value: number; // 0 – 5, may be fractional
    size?: number;
    onChange?: (value: number) => void; // omit for a read-only display
}

const StarRating: React.FC<StarRatingProps> = ({ value, size = 16, onChange }) => {
    const [hover, setHover] = useState<number | null>(null);
    const shown = hover ?? value;

    return (
        <div
            className="inline-flex gap-0.5"
            onMouseLeave={() => setHover(null)}
            role={onChange ? 'group' : 'img'}
            aria-label={onChange ? 'Your rating' : `${Number(value.toFixed(1))} out of 5 stars`}
        >
            {[1, 2, 3, 4, 5].map(star => {
                // How much of this star is filled: 0 to 1
                const fill = Math.max(0, Math.min(1, shown - (star - 1)));
                return (
                    <span key={star} className="relative inline-block" style={{ width: size, height: size }}>
                        <Star size={size} className="text-[#8B5E3C]/35" />
                        <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                            <Star size={size} className="text-[#D2691E] fill-[#D2691E]" />
                        </span>

                        {/* Left half picks a half star, right half a full one */}
                        {onChange && [star - 0.5, star].map((v, i) => (
                            <button
                                key={v}
                                type="button"
                                onClick={() => onChange(v)}
                                onMouseEnter={() => setHover(v)}
                                aria-label={`${v} star${v === 1 ? '' : 's'}`}
                                aria-pressed={value === v}
                                className="absolute top-0 bottom-0 w-1/2 cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-[#5e3f28]"
                                style={{ left: i === 0 ? 0 : '50%' }}
                            />
                        ))}
                    </span>
                );
            })}
        </div>
    );
};

export default StarRating;
