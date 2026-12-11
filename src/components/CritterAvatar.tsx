import { CritterId, getCritterById } from '../game/types';

interface CritterAvatarProps {
  critter: CritterId;
  size?: number;
  className?: string;
}

export function CritterAvatar({ critter, size = 44, className = '' }: CritterAvatarProps) {
  const profile = getCritterById(critter);
  const isMochiBear = critter === 'dudu' || critter === 'bubu';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Soft pastel circular backdrop */}
      <circle cx="32" cy="34" r="28" fill="#FFFDF8" stroke="#E8DFD5" strokeWidth="2" />

      {/* Ears / Top Features */}
      {critter === 'mochi' && (
        <>
          <ellipse
            cx="17"
            cy="24"
            rx="5.5"
            ry="13"
            transform="rotate(-20 17 24)"
            fill={profile.bodyColor}
            stroke="#4A3832"
            strokeWidth="2.2"
          />
          <ellipse cx="17" cy="24" rx="2.6" ry="8.5" transform="rotate(-20 17 24)" fill={profile.earInner} />
          <ellipse
            cx="47"
            cy="24"
            rx="5.5"
            ry="13"
            transform="rotate(20 47 24)"
            fill={profile.bodyColor}
            stroke="#4A3832"
            strokeWidth="2.2"
          />
          <ellipse cx="47" cy="24" rx="2.6" ry="8.5" transform="rotate(20 47 24)" fill={profile.earInner} />
        </>
      )}

      {(critter === 'boba' || critter === 'dudu') && (
        <>
          <circle
            cx={critter === 'dudu' ? 16 : 18}
            cy="20"
            r="7.2"
            fill={profile.bodyColor}
            stroke="#4A3128"
            strokeWidth="2.2"
          />
          <circle cx={critter === 'dudu' ? 16 : 18} cy="20" r="3.8" fill={profile.earInner} />
          <circle
            cx={critter === 'dudu' ? 48 : 46}
            cy="20"
            r="7.2"
            fill={profile.bodyColor}
            stroke="#4A3128"
            strokeWidth="2.2"
          />
          <circle cx={critter === 'dudu' ? 48 : 46} cy="20" r="3.8" fill={profile.earInner} />
        </>
      )}

      {critter === 'bubu' && (
        <>
          <circle cx="16" cy="20" r="7.2" fill="#4A3128" />
          <circle cx="48" cy="20" r="7.2" fill="#4A3128" />
        </>
      )}

      {critter === 'yuzu' && (
        <>
          <path d="M13 28 L16 11 L26 22 Z" fill={profile.bodyColor} stroke="#4A3832" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M16 25 L17.5 16 L23 22 Z" fill={profile.earInner} />
          <path d="M51 28 L48 11 L38 22 Z" fill={profile.bodyColor} stroke="#4A3832" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M48 25 L46.5 16 L41 22 Z" fill={profile.earInner} />
        </>
      )}

      {critter === 'matcha' && (
        <>
          <circle cx="22" cy="21" r="7" fill={profile.bodyColor} stroke="#4A3832" strokeWidth="2.2" />
          <circle cx="42" cy="21" r="7" fill={profile.bodyColor} stroke="#4A3832" strokeWidth="2.2" />
        </>
      )}

      {/* Head */}
      <ellipse
        cx="32"
        cy="36"
        rx={isMochiBear ? 20.5 : 19}
        ry={isMochiBear ? 17 : 16.5}
        fill={profile.bodyColor}
        stroke="#4A3128"
        strokeWidth="2.2"
      />

      {/* Daisy on Matcha's head */}
      {critter === 'matcha' && (
        <g transform="translate(32 16)">
          <circle cx="0" cy="-4" r="3" fill="#FFFFFF" />
          <circle cx="3.8" cy="-1.2" r="3" fill="#FFFFFF" />
          <circle cx="2.4" cy="3.2" r="3" fill="#FFFFFF" />
          <circle cx="-2.4" cy="3.2" r="3" fill="#FFFFFF" />
          <circle cx="-3.8" cy="-1.2" r="3" fill="#FFFFFF" />
          <circle cx="0" cy="0" r="2.7" fill="#FFD25A" />
        </g>
      )}

      {/* Cream muzzle for Boba & Yuzu */}
      {(critter === 'boba' || critter === 'yuzu') && (
        <ellipse cx="32" cy="40" rx="7.5" ry="5.5" fill="#FFF6EA" />
      )}

      {/* Blush cheeks */}
      {isMochiBear ? (
        <>
          <ellipse cx="19" cy="40.5" rx="4.6" ry="3.7" fill={profile.cheekColor} opacity="0.88" />
          <ellipse cx="45" cy="40.5" rx="4.6" ry="3.7" fill={profile.cheekColor} opacity="0.88" />
        </>
      ) : (
        <>
          <ellipse cx="20.5" cy="40" rx="4" ry="2.4" fill={profile.cheekColor} opacity="0.65" />
          <ellipse cx="43.5" cy="40" rx="4" ry="2.4" fill={profile.cheekColor} opacity="0.65" />
        </>
      )}

      {/* Eyes */}
      <circle cx={isMochiBear ? 24.5 : 25} cy={isMochiBear ? 36 : 34.5} r="2.6" fill="#4A3128" />
      {!isMochiBear && <circle cx="25.9" cy="33.5" r="0.95" fill="#FFFFFF" />}
      <circle cx={isMochiBear ? 39.5 : 39} cy={isMochiBear ? 36 : 34.5} r="2.6" fill="#4A3128" />
      {!isMochiBear && <circle cx="39.9" cy="33.5" r="0.95" fill="#FFFFFF" />}

      {/* Cute smile */}
      <path
        d={
          isMochiBear
            ? 'M29.2 38.5 Q30.6 40.8 32 38.5 Q33.4 40.8 34.8 38.5'
            : 'M28.5 39.5 Q30.2 42 32 39.5 Q33.8 42 35.5 39.5'
        }
        stroke="#4A3128"
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />

      {/* Neck accent: Bubu bow-tie, Dudu mini heart, or cozy scarf */}
      {critter === 'bubu' ? (
        <g transform="translate(32 53)">
          <ellipse cx="-5.5" cy="0" rx="5.2" ry="3.4" transform="rotate(-14 -5.5 0)" fill="#4A3128" />
          <ellipse cx="5.5" cy="0" rx="5.2" ry="3.4" transform="rotate(14 5.5 0)" fill="#4A3128" />
          <circle cx="0" cy="0" r="2.6" fill="#4A3128" />
        </g>
      ) : critter === 'dudu' ? (
        <path
          d="M32 57.5 C32 57.5 26.2 53.6 26.2 50.6 C26.2 48.9 27.6 47.8 29.2 48.4 C30.4 48.8 31.3 49.7 32 50.5 C32.7 49.7 33.6 48.8 34.8 48.4 C36.4 47.8 37.8 48.9 37.8 50.6 C37.8 53.6 32 57.5 32 57.5Z"
          fill="#E85A5A"
          stroke="#4A3128"
          strokeWidth="1.5"
        />
      ) : (
        <rect x="20" y="49" width="24" height="6.5" rx="3.2" fill={profile.scarfColor} stroke="#4A3832" strokeWidth="1.8" />
      )}
    </svg>
  );
}
