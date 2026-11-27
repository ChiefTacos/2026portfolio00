import { useGLTF, useTexture, useVideoTexture, useAnimations, MeshTransmissionMaterial, Html  } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { animate, useMotionValue } from "framer-motion";
import { useEffect, useRef, useState, useMemo}  from "react";
import React from 'react';
import * as THREE from "three";
import { useStore } from '../store/useStore'
import { getStorage, ref, uploadBytes, getDownloadURL, getMetadata } from "firebase/storage";
import { storage } from "../firebase";
import jsmediatags from "jsmediatags/dist/jsmediatags.min.js";

// WOW WEATHER WIDGET BETWEEN CLOCKS
const WEATHER_CSS = `
@keyframes wx-flip-out{
  0%{transform:perspective(1200px) translateY(0) rotateY(0deg) scale(1)}
  100%{transform:perspective(1200px) translateY(-18px) rotateY(90deg) scale(1.06)}
}
@keyframes wx-flip-in{
  0%{transform:perspective(1200px) translateY(-18px) rotateY(-90deg) scale(1.06)}
  100%{transform:perspective(1200px) translateY(0) rotateY(0deg) scale(1)}
}
.wx-flip-out{animation:wx-flip-out .28s cubic-bezier(.4,0,1,1) forwards}
.wx-flip-in{animation:wx-flip-in .32s cubic-bezier(0,0,.2,1) both}
`;

/* ---------- MOCK FORECAST (replace with real data, same shape) ---------- */
const WX_LABELS = {
  clear: 'Clear Sky', partly: 'Partly Cloudy', cloudy: 'Overcast',
  rain: 'Rain', storm: 'Thunderstorms', snow: 'Snow', fog: 'Fog',
};
const WX_PATTERN = ['clear', 'partly', 'partly', 'cloudy', 'rain', 'storm', 'cloudy', 'partly', 'clear', 'fog'];
const WX_DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

const wxFmtClock = (hours) => {
  let hh = Math.floor(hours);
  let mm = Math.round((hours - hh) * 60);
  if (mm === 60) { hh += 1; mm = 0; }
  return `${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh >= 12 ? 'PM' : 'AM'}`;
};
const wxFmtHour = (hr) => `${hr % 12 || 12} ${hr >= 12 ? 'PM' : 'AM'}`;

const buildMockForecast = () => {
  const now = new Date();
  return Array.from({ length: 10 }, (_, d) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
    const cond = WX_PATTERN[d];
    const wet = cond === 'rain' || cond === 'storm';
    const hi = 27 + Math.round(Math.sin(d * 0.9) * 3) + (cond === 'clear' ? 3 : wet ? -4 : 0);
    const lo = hi - 9 - (d % 3);
    const sunrise = 6.4 + d * 0.03;
    const sunset = 18.1 + d * 0.02;

    const hourly = Array.from({ length: 24 }, (_, hr) => {
      const temp = Math.round(lo + (hi - lo) * (0.5 + 0.5 * Math.cos(((hr - 15) / 24) * 2 * Math.PI)));
      const night = hr + 0.5 < sunrise || hr + 0.5 >= sunset;
      let type = cond;
      if (cond === 'partly' && hr % 6 === 0) type = 'cloudy';
      if (cond === 'rain' && (hr < 9 || hr > 21)) type = 'cloudy';
      if (cond === 'storm') type = hr >= 14 && hr <= 19 ? 'storm' : hr >= 10 && hr < 14 ? 'rain' : 'cloudy';
      if (cond === 'fog' && hr >= 11 && hr <= 17) type = 'partly';
      return { hr, temp, type, night };
    });

    return {
      label: d === 0 ? 'Today' : date.toLocaleDateString(undefined, { weekday: 'short' }),
      long: date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }),
      cond,
      condLabel: WX_LABELS[cond],
      hi,
      lo,
      precip: wet ? 70 + ((d * 7) % 25) : cond === 'cloudy' ? 25 : cond === 'fog' ? 15 : cond === 'partly' ? 10 : 3,
      wind: 8 + ((d * 5) % 13),
      windDir: WX_DIRS[(d * 3) % 8],
      humidity: wet ? 80 + (d % 8) : 45 + ((d * 4) % 20),
      sunrise: wxFmtClock(sunrise),
      sunset: wxFmtClock(sunset),
      hourly,
    };
  });
};

/* ---------- WEATHER ICON (SVG) ---------- */
const WxIcon = ({ type, night = false, className = 'w-6 h-6' }) => {
  const CLOUD = 'M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 9.3 4.35 4.35 0 0 0 7 18z';
  const MOON = 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z';

  const sunAt = (cx, cy, r) => (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#fbbf24" />
      <g stroke="#fbbf24" strokeWidth="1.5" strokeLinecap="round">
        {Array.from({ length: 8 }).map((_, i) => (
          <line
            key={i}
            x1={cx} y1={cy - r - 1.6} x2={cx} y2={cy - r - 3.2}
            transform={`rotate(${i * 45} ${cx} ${cy})`}
          />
        ))}
      </g>
    </g>
  );

  let content;
  switch (type) {
    case 'clear':
      content = night ? <path d={MOON} fill="#e2e8f0" /> : sunAt(12, 12, 4.2);
      break;
    case 'partly':
      content = (
        <>
          {night
            ? <path d={MOON} fill="#e2e8f0" transform="scale(.6)" />
            : sunAt(9, 9, 3.2)}
          <path d={CLOUD} fill="#e2e8f0" stroke="#94a3b8" strokeWidth="0.6" transform="translate(1 4)" />
        </>
      );
      break;
    case 'cloudy':
      content = <path d={CLOUD} fill="#cbd5e1" stroke="#94a3b8" strokeWidth="0.6" transform="translate(0 2)" />;
      break;
    case 'rain':
      content = (
        <>
          <path d={CLOUD} fill="#94a3b8" stroke="#64748b" strokeWidth="0.6" transform="translate(0 -2)" />
          <g stroke="#60a5fa" strokeWidth="1.6" strokeLinecap="round">
            <line x1="8.5" y1="17.5" x2="7.5" y2="21" />
            <line x1="12.5" y1="17.5" x2="11.5" y2="21" />
            <line x1="16.5" y1="17.5" x2="15.5" y2="21" />
          </g>
        </>
      );
      break;
    case 'storm':
      content = (
        <>
          <path d={CLOUD} fill="#64748b" stroke="#475569" strokeWidth="0.6" transform="translate(0 -2)" />
          <path d="M13 15.5 L9.5 20.5 H12 L11 23.5 L15.5 18 H13 L14 15.5 Z" fill="#fde047" stroke="#ca8a04" strokeWidth="0.4" />
        </>
      );
      break;
    case 'snow':
      content = (
        <>
          <path d={CLOUD} fill="#cbd5e1" stroke="#94a3b8" strokeWidth="0.6" transform="translate(0 -2)" />
          <circle cx="8" cy="19.5" r="1.1" fill="#fff" />
          <circle cx="12" cy="21.2" r="1.1" fill="#fff" />
          <circle cx="16" cy="19.5" r="1.1" fill="#fff" />
        </>
      );
      break;
    case 'fog':
      content = (
        <>
          <path d={CLOUD} fill="#e2e8f0" opacity="0.9" transform="translate(0 -2)" />
          <g stroke="#cbd5e1" strokeWidth="1.5" strokeLinecap="round">
            <line x1="6" y1="18.5" x2="18" y2="18.5" />
            <line x1="8" y1="21.5" x2="16" y2="21.5" />
          </g>
        </>
      );
      break;
    default:
      content = <path d={CLOUD} fill="#cbd5e1" />;
  }

  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      {content}
    </svg>
  );
};

/* ---------- EXPANDED 10-DAY FORECAST CARD ---------- */
const WeatherForecastCard = ({ forecast, width, height }) => {
  const [sel, setSel] = useState(0);
  const hourlyRef = useRef(null);
  const day = forecast[sel];
  const nowHr = new Date().getHours();

  const allLo = Math.min(...forecast.map((d) => d.lo));
  const allHi = Math.max(...forecast.map((d) => d.hi));
  const span = allHi - allLo || 1;

  // Today scrolls to the current hour, other days start at midnight
  useEffect(() => {
    const el = hourlyRef.current;
    if (!el) return;
    const target = sel === 0 ? Math.max(0, (nowHr - 1) * 56) : 0;
    el.scrollTo({ left: target, behavior: 'smooth' });
  }, [sel]);

  return (
    <div
      className="lg:scale-110 lg:text-xl text-2xl relative overflow-hidden rounded-3xl border border-white/10 shadow-2xl text-left text-white select-none flex flex-col"
      style={{
        width,
        height,
        background: 'linear-gradient(160deg,#1e3a8a 0%,#4c1d95 55%,#0f172a 100%)',
      }}
    >
      <div className="absolute inset-0 bg-black/20 pointer-events-none" />

      {/* Header */}
      <div className="relative flex items-center justify-between px-4 pt-3 pb-2">
        <span className="text-2xl font-bold uppercase tracking-widest">10-Day Forecast</span>
        <span className="text-[18px] uppercase tracking-widest opacity-40">Double-click to flip back</span>
      </div>

      <div className="relative flex-1 min-h-0 flex gap-2 px-2 lg:px-3 pb-3">
        {/* DAY LIST */}
        <div className="w-[26%] lg:w-[46%] shrink-0 overflow-y-auto pr-1 space-y-1 custom-tz-scrollbar">
          {forecast.map((d, i) => (
            <button
              key={i}
              data-wx-nodbl
              onMouseEnter={() => setSel(i)}
              onClick={() => setSel(i)}
              className={`w-full flex items-center gap-1.5 lg:gap-2 px-2 lg:px-2.5 py-1.5 rounded-xl border transition-all ${
                i === sel
                  ? 'bg-white/20 border-yellow-500/70'
                  : 'bg-white/5 border-white/5 hover:bg-white/10'
              }`}
            >
              <span className="w-10 lg:w-12 font-bold text-lg text-left">{d.label}</span>
              <WxIcon type={d.cond} className="w-8 h-8 shrink-0" />

              {/* mobile: compact high / low */}
              <span className="ml-auto lg:hidden font-bold text-[28px]">
                {d.hi}°<span className="ml-1 font-normal opacity-50">{d.lo}°</span>
              </span>

              {/* desktop: precip + range bar */}
              <span className="hidden lg:block w-8 text-lg text-sky-300 text-left">{d.precip}%</span>
              <span className="hidden lg:block w-6 text-right opacity-60">{d.lo}°</span>
              <div className="hidden lg:block relative flex-1 h-1 rounded-full bg-white/15 min-w-[28px]">
                <div
                  className="absolute h-full rounded-full bg-gradient-to-r from-sky-300 to-amber-300"
                  style={{
                    left: `${((d.lo - allLo) / span) * 100}%`,
                    width: `${((d.hi - d.lo) / span) * 100}%`,
                  }}
                />
              </div>
              <span className="hidden lg:block w-6 font-bold">{d.hi}°</span>
            </button>
          ))}
        </div>

        {/* DAY DETAILS */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-2 overflow-y-auto custom-tz-scrollbar">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-lg font-bold truncate">{day.long}</div>
              <div className="text-[20px] opacity-70">{day.condLabel}</div>
            </div>
            <WxIcon type={day.cond} className="w-10 h-10 shrink-0" />
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-3 gap-1.5">
            {[
              ['High / Low', `${day.hi}° / ${day.lo}°`],
              ['Wind', `${day.wind} km/h ${day.windDir}`],
              ['Humidity', `${day.humidity}%`],
              ['Precip', `${day.precip}%`],
              ['Sunrise', day.sunrise],
              ['Sunset', day.sunset],
            ].map(([k, v]) => (
              <div key={k} className="bg-white/10 border border-white/10 rounded-xl px-2 py-1.5">
                <div className="text-[18px] uppercase tracking-widest opacity-50">{k}</div>
                <div className=" font-semibold">{v}</div>
              </div>
            ))}
          </div>

          <div className="text-[20px] uppercase tracking-widest opacity-50">Hourly</div>
          <div
            ref={hourlyRef}
            data-wx-nodbl
            onWheel={(e) => {
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && hourlyRef.current) {
                hourlyRef.current.scrollLeft += e.deltaY;
              }
            }}
            className="flex overflow-x-auto rounded-xl bg-black/20 py-2 custom-tz-scrollbar"
          >
            {day.hourly.map((hr) => {
              const isNow = sel === 0 && hr.hr === nowHr;
              return (
                <div
                  key={hr.hr}
                  className={`w-20 shrink-0 flex flex-col items-center gap-1 py-1 rounded-lg ${
                    isNow ? 'bg-white/20' : ''
                  }`}
                >
                  <span className=" opacity-70">{isNow ? 'Now' : wxFmtHour(hr.hr)}</span>
                  <WxIcon type={hr.type} night={hr.night} className="w-12 h-12 lg:w-12 lg:h-12" />
                  <span className=" font-semibold">{hr.temp}°</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

// cuckoo clock
const CLOCK_CSS = `
.ck-pendulum{transform-origin:70px 141px;animation:ck-swing 1s ease-in-out infinite alternate}
@keyframes ck-swing{from{transform:rotate(-9deg)}to{transform:rotate(9deg)}}

.ck-weight{transform-box:fill-box;transform-origin:50% 0%;animation:ck-sway 3s ease-in-out infinite alternate}
@keyframes ck-sway{from{transform:rotate(-1.4deg)}to{transform:rotate(1.4deg)}}

.ck-dancer{transform-box:fill-box;transform-origin:50% 50%;animation:ck-turn 2.2s ease-in-out infinite alternate}
@keyframes ck-turn{from{transform:scaleX(1)}to{transform:scaleX(-1)}}

.ck-leaf-l{transform-box:fill-box;transform-origin:0% 50%}
.ck-leaf-r{transform-box:fill-box;transform-origin:100% 50%}
.ck-bird{transform-box:fill-box;transform-origin:50% 100%;transform:scale(.55)}

.ck-on .ck-leaf-l{animation:ck-open-l 1.2s ease-in-out both;animation-iteration-count:var(--ck-n)}
.ck-on .ck-leaf-r{animation:ck-open-r 1.2s ease-in-out both;animation-iteration-count:var(--ck-n)}
.ck-on .ck-bird{animation:ck-pop 1.2s ease-in-out both;animation-iteration-count:var(--ck-n)}

@keyframes ck-open-l{0%{transform:scaleX(1)}10%{transform:scaleX(.12)}85%{transform:scaleX(.12)}97%,100%{transform:scaleX(1)}}
@keyframes ck-open-r{0%{transform:scaleX(1)}10%{transform:scaleX(.12)}85%{transform:scaleX(.12)}97%,100%{transform:scaleX(1)}}
@keyframes ck-pop{
  0%,8%{transform:scale(.55)}
  20%{transform:scale(1.35)} 34%{transform:scale(1)}
  48%{transform:scale(1.35)} 62%{transform:scale(1)}
  76%{transform:scale(1.35)} 90%,100%{transform:scale(.55)}
}

/* ---- matrix face ---- */
.mx-col{animation-name:mx-fall;animation-timing-function:linear;animation-iteration-count:infinite}
@keyframes mx-fall{from{transform:translateY(-70px)}to{transform:translateY(210px)}}
.mx-glow{animation:mx-flicker 3.2s ease-in-out infinite}
@keyframes mx-flicker{0%,100%{opacity:1}48%{opacity:.85}50%{opacity:.96}52%{opacity:.78}}
.mx-scan{animation:mx-scan 4.5s linear infinite}
@keyframes mx-scan{from{transform:translateY(-20px)}to{transform:translateY(200px)}}
`;

const ROMAN = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];

// Available clock faces (used by the "Change Clock Face" screen)
const CLOCK_FACES = [
  {
    value: 'cuckoo',
    label: 'Black Forest Cuckoo',
    // desc: 'The original. Carved chalet with a swinging pendulum, dancers and a cuckoo that calls on the hour.',
  },
  {
    value: 'minimal',
    label: 'Minimal White',
    // desc: 'Sleek white dial with clean markers and slim black hands.',
  },
  {
    value: 'matrix',
    label: 'Matrix Terminal',
    // desc: 'Green digital rain with glowing neon hands and a subtle flicker.',
  },
  {
    value: 'classic',
    label: 'Classic Wall Clock',
    // desc: '20th century numbered dial with black bezel and red sweep hand. No animation.',
  },
];

/* =====================================================================
   FACE 1: BLACK FOREST CUCKOO (the original)
   ===================================================================== */
const coneHalfWidth = (y) => (y < 18 ? 6 + ((y - 6) / 12) : 7 * (1 - (y - 18) / 20));

const CuckooCone = ({ p }) => (
  <>
    <line x1="0" y1="-12" x2="0" y2="3" stroke="#b8862b" strokeWidth="0.9" strokeDasharray="1.3 0.8" />
    <circle cx="0" cy="3.5" r="1.6" fill="none" stroke="#b8862b" strokeWidth="0.9" />
    <path
      d="M-6 7 C-8 19 -6 31 0 39 C6 31 8 19 6 7 C4 3 -4 3 -6 7 Z"
      fill={`url(#${p}cone)`}
      stroke="#2a170c"
      strokeWidth="0.6"
    />
    {[11, 17, 23, 29, 34].map((y) => {
      const hw = coneHalfWidth(y);
      return (
        <path
          key={y}
          d={`M${-hw} ${y} Q0 ${y + 4} ${hw} ${y}`}
          fill="none"
          stroke="rgba(0,0,0,0.4)"
          strokeWidth="0.6"
        />
      );
    })}
  </>
);

const CuckooFace = ({ h, m, s, p }) => {
  // Cuckoo triggers: on the hour (h cuckoos) and on the half hour (1 cuckoo)
  const cuckooCycles = m === 30 ? 1 : (h % 12 || 12);
  const cuckooActive =
    (m === 0 && s < Math.ceil(cuckooCycles * 1.2) + 1) || (m === 30 && s < 3);

  return (
    <svg
      viewBox="0 0 140 200"
      className={`w-14 h-20 overflow-visible ${cuckooActive ? 'ck-on' : ''}`}
      style={{ '--ck-n': cuckooCycles }}
    >
      <defs>
        <linearGradient id={`${p}wood`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8a5a33" />
          <stop offset="1" stopColor="#4f2f19" />
        </linearGradient>
        <linearGradient id={`${p}gold`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f7df8a" />
          <stop offset="0.5" stopColor="#d4a238" />
          <stop offset="1" stopColor="#8a5f17" />
        </linearGradient>
        <radialGradient id={`${p}dial`} cx="0.45" cy="0.4" r="0.7">
          <stop offset="0" stopColor="#fffaf0" />
          <stop offset="1" stopColor="#e6d7b5" />
        </radialGradient>
        <linearGradient id={`${p}cone`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#4a2a17" />
          <stop offset="0.45" stopColor="#9a6a45" />
          <stop offset="1" stopColor="#3a2112" />
        </linearGradient>
        <pattern id={`${p}plank`} width="5" height="10" patternUnits="userSpaceOnUse">
          <line x1="0" y1="0" x2="0" y2="10" stroke="rgba(0,0,0,0.28)" strokeWidth="0.6" />
        </pattern>
        <pattern id={`${p}plaster`} width="7" height="7" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="2" r="0.45" fill="rgba(60,40,20,0.35)" />
          <circle cx="5" cy="5" r="0.35" fill="rgba(60,40,20,0.3)" />
          <circle cx="4.5" cy="1" r="0.3" fill="rgba(255,255,255,0.55)" />
        </pattern>
      </defs>

      {/* ---------- PENDULUM (behind base) ---------- */}
      <g className="ck-pendulum">
        <line x1="70" y1="141" x2="70" y2="164" stroke="#d4a238" strokeWidth="1.2" />
        <circle cx="70" cy="171" r="7" fill={`url(#${p}gold)`} stroke="#7a5518" strokeWidth="0.8" />
        <circle cx="70" cy="171" r="4.8" fill="none" stroke="rgba(90,55,10,0.6)" strokeWidth="0.6" />
        <path d="M70 166 Q73.2 171 70 176 Q66.8 171 70 166 Z" fill="#7a5518" />
      </g>

      {/* ---------- HANGING PINE-CONE WEIGHTS ---------- */}
      <g className="ck-weight">
        <g transform="translate(36 150)"><CuckooCone p={p} /></g>
      </g>
      <g className="ck-weight" style={{ animationDelay: '-1.4s' }}>
        <g transform="translate(104 150)"><CuckooCone p={p} /></g>
      </g>

      {/* ---------- CHALET BODY ---------- */}
      <rect x="16" y="58" width="108" height="28" fill={`url(#${p}wood)`} />
      <rect x="16" y="58" width="108" height="28" fill={`url(#${p}plank)`} />
      <rect x="16" y="86" width="108" height="47" fill="#cdbd9b" />
      <rect x="16" y="86" width="108" height="47" fill={`url(#${p}plaster)`} />
      <rect x="16" y="86" width="4" height="47" fill="#4a2c17" />
      <rect x="120" y="86" width="4" height="47" fill="#4a2c17" />
      <rect x="16" y="86" width="108" height="3" fill="#4a2c17" />
      <line x1="20" y1="131" x2="42" y2="116" stroke="#5a3820" strokeWidth="1.6" />
      <line x1="120" y1="131" x2="98" y2="116" stroke="#5a3820" strokeWidth="1.6" />
      <rect x="16" y="62" width="108" height="5" fill="rgba(0,0,0,0.25)" />

      {/* ---------- DANCER WINDOW ---------- */}
      <path d="M58 80 V66 Q58 60 70 60 Q82 60 82 66 V80 Z" fill="#1b0f07" stroke="#d4a238" strokeWidth="1" />
      <g className="ck-dancer">
        <circle cx="65" cy="68.6" r="1.7" fill="#f0c9a0" />
        <path d="M62.4 79 L65 71 L67.6 79 Z" fill="#b91c1c" />
        <rect x="63.6" y="70.4" width="2.8" height="2" fill="#fff" opacity="0.8" />
      </g>
      <g className="ck-dancer" style={{ animationDelay: '-0.8s' }}>
        <circle cx="75" cy="68.6" r="1.7" fill="#f0c9a0" />
        <path d="M72.4 79 L75 71 L77.6 79 Z" fill="#2563eb" />
        <rect x="73.8" y="66.4" width="2.4" height="1" rx="0.5" fill="#2d1a0d" />
      </g>
      <ellipse cx="70" cy="79.6" rx="10" ry="1.2" fill="#6b4226" />

      {/* ---------- UPPER SIDE WINDOWS ---------- */}
      {[24, 102].map((x) => (
        <g key={`u${x}`}>
          <rect x={x - 3} y="64" width="3" height="12" fill="#5a3820" />
          <rect x={x + 14} y="64" width="3" height="12" fill="#5a3820" />
          <rect x={x} y="64" width="14" height="12" fill="#2a3a4a" stroke="#e8dcc0" strokeWidth="1" />
          <line x1={x + 7} y1="64" x2={x + 7} y2="76" stroke="#e8dcc0" strokeWidth="0.8" />
          <line x1={x} y1="70" x2={x + 14} y2="70" stroke="#e8dcc0" strokeWidth="0.8" />
          <rect x={x} y="64" width="14" height="12" fill="rgba(255,255,255,0.08)" />
        </g>
      ))}

      {/* ---------- BALCONY RAILING ---------- */}
      <rect x="14" y="80" width="112" height="2.2" rx="1" fill="#3a2112" />
      {Array.from({ length: 19 }).map((_, i) => (
        <line key={i} x1={20 + i * 5.7} y1="82" x2={20 + i * 5.7} y2="86" stroke="#3a2112" strokeWidth="1.2" strokeLinecap="round" />
      ))}
      <rect x="14" y="85.4" width="112" height="1.8" rx="0.8" fill="#3a2112" />

      {/* ---------- LOWER SIDE WINDOWS + FLOWER BOXES ---------- */}
      {[24, 102].map((x) => (
        <g key={`l${x}`}>
          <rect x={x - 3} y="96" width="3" height="18" fill="#5a3820" />
          <rect x={x + 14} y="96" width="3" height="18" fill="#5a3820" />
          <rect x={x} y="96" width="14" height="18" fill="#2a3a4a" stroke="#e8dcc0" strokeWidth="1" />
          <line x1={x + 7} y1="96" x2={x + 7} y2="114" stroke="#e8dcc0" strokeWidth="0.8" />
          <line x1={x} y1="105" x2={x + 14} y2="105" stroke="#e8dcc0" strokeWidth="0.8" />
          <rect x={x - 2} y="114" width="18" height="4" rx="0.8" fill="#5a3820" />
          {[0, 1, 2, 3, 4].map((f) => (
            <circle key={f} cx={x + f * 3.5} cy="113.4" r="1.3" fill={f % 2 ? '#f472b6' : '#dc2626'} />
          ))}
        </g>
      ))}

      {/* ---------- BASE PLATFORM ---------- */}
      <path d="M6 133 Q70 128 134 133 L138 141 Q70 148 2 141 Z" fill={`url(#${p}wood)`} stroke="#2d1a0d" strokeWidth="0.8" />
      <path d="M6 133 Q70 128 134 133" fill="none" stroke="#4d7c2f" strokeWidth="1.8" strokeLinecap="round" />

      {/* ---------- GABLE FACE ---------- */}
      <polygon points="10,60 70,17 130,60" fill={`url(#${p}wood)`} />
      <polygon points="10,60 70,17 130,60" fill={`url(#${p}plank)`} />

      {/* ---------- CUCKOO DOOR ---------- */}
      <path d="M60 47 V36 A10 10 0 0 1 80 36 V47 Z" fill="none" stroke="#d4a238" strokeWidth="1.2" />
      <path d="M62 46 V36 A8 8 0 0 1 78 36 V46 Z" fill="#1a0d05" />
      <g className="ck-bird">
        <ellipse cx="70" cy="41" rx="3.4" ry="4.2" fill="#7c5a3a" />
        <path d="M66.8 40 Q70 46 73.2 40" fill="none" stroke="#5a3d22" strokeWidth="0.6" />
        <circle cx="70" cy="36.4" r="2.2" fill="#a07a52" />
        <circle cx="69.1" cy="35.9" r="0.45" fill="#000" />
        <circle cx="70.9" cy="35.9" r="0.45" fill="#000" />
        <path d="M69 37.4 L71 37.4 L70 39.4 Z" fill="#f59e0b" />
      </g>
      <path className="ck-leaf-l" d="M62 46 V36 A8 8 0 0 1 70 28 V46 Z" fill="#8a5a33" stroke="#3a2112" strokeWidth="0.6" />
      <path className="ck-leaf-r" d="M78 46 V36 A8 8 0 0 0 70 28 V46 Z" fill="#7a4b2a" stroke="#3a2112" strokeWidth="0.6" />
      <circle cx="68.8" cy="38" r="0.7" fill="#d4a238" />
      <circle cx="71.2" cy="38" r="0.7" fill="#d4a238" />

      {/* ---------- ROOF BARGEBOARDS ---------- */}
      <rect x="2" y="59" width="136" height="3.4" rx="1.4" fill="#3a2112" />
      <path d="M4 61 L70 12 L136 61" fill="none" stroke="#3a2112" strokeWidth="6.4" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M4 61 L70 12 L136 61" fill="none" stroke="#7b4c2a" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M4 61 L70 12 L136 61" fill="none" stroke="#2d1a0d" strokeWidth="0.9" strokeDasharray="3 1.6" strokeLinejoin="round" />
      {Array.from({ length: 9 }).map((_, i) => {
        const t = 0.07 + i * 0.105;
        const x = 4 + t * 66;
        const y = 61 - t * 49 + 4.2;
        return (
          <g key={i}>
            <circle cx={x} cy={y} r="1.7" fill="#4a2c17" />
            <circle cx={140 - x} cy={y} r="1.7" fill="#4a2c17" />
          </g>
        );
      })}

      {/* ---------- FINIAL ---------- */}
      <ellipse cx="70" cy="9" rx="3.2" ry="4" fill={`url(#${p}wood)`} stroke="#2d1a0d" strokeWidth="0.5" />
      <circle cx="70" cy="3.4" r="1.9" fill="#a06a3a" stroke="#2d1a0d" strokeWidth="0.4" />
      <rect x="68.4" y="12" width="3.2" height="2.4" fill="#d4a238" />

      {/* ---------- DIAL ---------- */}
      <circle cx="70" cy="108" r="23.5" fill={`url(#${p}gold)`} stroke="#5a3a0e" strokeWidth="0.6" />
      <circle cx="70" cy="108" r="21.4" fill="#3a2112" />
      <circle cx="70" cy="108" r="21" fill={`url(#${p}dial)`} />

      {Array.from({ length: 60 }).map((_, i) => (
        <line
          key={i}
          x1="70" y1={i % 5 === 0 ? 88.8 : 89.2}
          x2="70" y2="90.3"
          stroke="#3b2412"
          strokeWidth={i % 5 === 0 ? 0.9 : 0.4}
          transform={`rotate(${i * 6} 70 108)`}
        />
      ))}

      {ROMAN.map((r, i) => {
        const a = (i * 30 * Math.PI) / 180;
        return (
          <text
            key={r + i}
            x={70 + Math.sin(a) * 14}
            y={108 - Math.cos(a) * 14 + 1.5}
            textAnchor="middle"
            fontSize="4.4"
            fontWeight="700"
            fontFamily="Georgia, 'Times New Roman', serif"
            fill="#2d1a0d"
          >
            {r}
          </text>
        );
      })}

      {/* Hour hand (spade) */}
      <g transform={`rotate(${(h % 12) * 30 + m * 0.5} 70 108)`}>
        <line x1="70" y1="112" x2="70" y2="101" stroke="#1a0f08" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M70 94.8 C72.4 97.5 72.8 99.8 70 101.4 C67.2 99.8 67.6 97.5 70 94.8 Z" fill="#1a0f08" />
      </g>

      {/* Minute hand (needle with diamond) */}
      <g transform={`rotate(${m * 6} 70 108)`}>
        <line x1="70" y1="113" x2="70" y2="97" stroke="#1a0f08" strokeWidth="1.2" strokeLinecap="round" />
        <path d="M70 98 L71.3 94 L70 89.6 L68.7 94 Z" fill="#1a0f08" />
      </g>

      {/* Second hand */}
      <g transform={`rotate(${s * 6} 70 108)`}>
        <line x1="70" y1="113" x2="70" y2="89" stroke="#d97706" strokeWidth="0.7" strokeLinecap="round" />
        <circle cx="70" cy="112.6" r="1.3" fill="#d97706" />
      </g>

      {/* Center cap */}
      <circle cx="70" cy="108" r="2.2" fill={`url(#${p}gold)`} stroke="#5a3a0e" strokeWidth="0.3" />
      <circle cx="70" cy="108" r="0.8" fill="#1a0f08" />
    </svg>
  );
};

/* =====================================================================
   FACE 2: MINIMAL WHITE
   ===================================================================== */
const MinimalFace = ({ h, m, s, p }) => (
  <svg viewBox="0 0 200 200" className="w-16 h-16 lg:w-20 lg:h-20 overflow-visible">
    <defs>
      <radialGradient id={`${p}mface`} cx="0.5" cy="0.38" r="0.8">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="1" stopColor="#ebebeb" />
      </radialGradient>
      <filter id={`${p}mshadow`} x="-25%" y="-25%" width="150%" height="160%">
        <feDropShadow dx="0" dy="4" stdDeviation="5" floodColor="#000" floodOpacity="0.5" />
      </filter>
      <filter id={`${p}mhand`} x="-30%" y="-30%" width="160%" height="160%">
        <feDropShadow dx="1.2" dy="2.2" stdDeviation="1.6" floodColor="#000" floodOpacity="0.28" />
      </filter>
    </defs>

    {/* Body */}
    <circle cx="100" cy="100" r="96" fill="#f4f4f4" filter={`url(#${p}mshadow)`} />
    <circle cx="100" cy="100" r="96" fill={`url(#${p}mface)`} stroke="#d6d6d6" strokeWidth="1.5" />
    <circle cx="100" cy="100" r="91" fill="none" stroke="#efefef" strokeWidth="1" />

    {/* Markers */}
    {Array.from({ length: 60 }).map((_, i) => {
      const quarter = i % 15 === 0;
      const hour = i % 5 === 0;
      return (
        <line
          key={i}
          x1="100"
          y1="10"
          x2="100"
          y2={quarter ? 27 : hour ? 21 : 14}
          stroke={hour ? '#111' : '#a8a8a8'}
          strokeWidth={quarter ? 4.6 : hour ? 2.6 : 0.8}
          strokeLinecap="round"
          transform={`rotate(${i * 6} 100 100)`}
        />
      );
    })}

    {/* Wordmark */}
    {/* <text
      x="100" y="68" textAnchor="middle" fontSize="7" letterSpacing="3.5"
      fontFamily="'Helvetica Neue', Helvetica, Arial, sans-serif" fill="#8c8c8c"
    >
      SIR
    </text>
    <text
      x="100" y="142" textAnchor="middle" fontSize="4.6" letterSpacing="2"
      fontFamily="'Helvetica Neue', Helvetica, Arial, sans-serif" fill="#b0b0b0"
    >
      MUR
    </text> */}

    {/* Hands */}
    <g filter={`url(#${p}mhand)`}>
      <g transform={`rotate(${(h % 12) * 30 + m * 0.5} 100 100)`}>
        <line x1="100" y1="112" x2="100" y2="56" stroke="#111" strokeWidth="7" strokeLinecap="round" />
      </g>
      <g transform={`rotate(${m * 6} 100 100)`}>
        <line x1="100" y1="115" x2="100" y2="30" stroke="#111" strokeWidth="4.6" strokeLinecap="round" />
      </g>
      <g transform={`rotate(${s * 6} 100 100)`}>
        <line x1="100" y1="122" x2="100" y2="20" stroke="#111" strokeWidth="1.3" strokeLinecap="round" />
        <circle cx="100" cy="30" r="2.6" fill="#111" />
      </g>
    </g>

    {/* Center cap */}
    <circle cx="100" cy="100" r="6.2" fill="#fff" stroke="#111" strokeWidth="2.6" />
    <circle cx="100" cy="100" r="1.5" fill="#111" />
  </svg>
);

/* =====================================================================
   FACE 3: MATRIX TERMINAL
   ===================================================================== */
const MX_CHARS = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄ0123456789';
const MX_COLS = Array.from({ length: 13 }, (_, c) => ({
  x: 20 + c * 13.3,
  dur: 4 + ((c * 37) % 7) * 0.7,
  delay: -((c * 53) % 9) * 0.9,
  chars: Array.from({ length: 8 }, (_, r) => MX_CHARS[(c * 7 + r * 11) % MX_CHARS.length]),
}));

const MatrixFace = ({ h, m, s, p }) => {
  const pad = (n) => String(n).padStart(2, '0');
  const mono = "'Courier New', ui-monospace, Menlo, monospace";

  return (
    <svg viewBox="0 0 200 200" className="w-16 h-16 lg:w-20 lg:h-20 overflow-visible">
      <defs>
        <clipPath id={`${p}mxclip`}>
          <circle cx="100" cy="100" r="90" />
        </clipPath>
        <radialGradient id={`${p}mxvig`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.45" stopColor="rgba(0,0,0,0)" />
          <stop offset="1" stopColor="rgba(0,0,0,0.9)" />
        </radialGradient>
        <filter id={`${p}mxglow`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.2" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Bezel */}
      <circle cx="100" cy="100" r="97" fill="#021006" stroke="#0f3d1c" strokeWidth="2" />
      <circle
        className="mx-glow"
        cx="100" cy="100" r="93.5"
        fill="none" stroke="#00ff66" strokeOpacity="0.6" strokeWidth="1.6"
        filter={`url(#${p}mxglow)`}
      />
      <circle cx="100" cy="100" r="90" fill="#010a04" />

      {/* Digital rain */}
      <g clipPath={`url(#${p}mxclip)`}>
        {MX_COLS.map((col, ci) => (
          <g
            key={ci}
            className="mx-col"
            style={{ animationDuration: `${col.dur}s`, animationDelay: `${col.delay}s` }}
          >
            {col.chars.map((ch, r) => (
              <text
                key={r}
                x={col.x}
                y={r * 9}
                textAnchor="middle"
                fontSize="8"
                fontFamily={mono}
                fill={r === col.chars.length - 1 ? '#d6ffe4' : '#00ff66'}
                opacity={0.1 + r * 0.1}
              >
                {ch}
              </text>
            ))}
          </g>
        ))}
        {/* soft scan band */}
        <rect className="mx-scan" x="0" y="0" width="200" height="14" fill="rgba(0,255,102,0.07)" />
        {/* darken edges + center so hands stay readable */}
        <circle cx="100" cy="100" r="90" fill={`url(#${p}mxvig)`} />
        <circle cx="100" cy="100" r="58" fill="rgba(0,10,4,0.45)" />
      </g>

      {/* Hour ticks */}
      {Array.from({ length: 12 }).map((_, i) => (
        <line
          key={i}
          x1="100" y1="10" x2="100" y2={i % 3 === 0 ? 22 : 16}
          stroke="#00ff66"
          strokeWidth={i % 3 === 0 ? 2.6 : 1.4}
          strokeLinecap="round"
          opacity="0.9"
          transform={`rotate(${i * 30} 100 100)`}
          filter={`url(#${p}mxglow)`}
        />
      ))}

      {/* Numerals */}
      {[['12', 0], ['3', 90], ['6', 180], ['9', 270]].map(([t, deg]) => {
        const a = (deg * Math.PI) / 180;
        return (
          <text
            key={t}
            x={100 + Math.sin(a) * 66}
            y={100 - Math.cos(a) * 66 + 4}
            textAnchor="middle"
            fontSize="12"
            fontWeight="700"
            fontFamily={mono}
            fill="#00ff66"
            filter={`url(#${p}mxglow)`}
          >
            {t}
          </text>
        );
      })}

      {/* Digital readout */}
      <text
        x="100" y="136" textAnchor="middle" fontSize="9" letterSpacing="1.5"
        fontFamily={mono} fill="#00ff66" opacity="0.85"
      >
        {pad(h)}:{pad(m)}:{pad(s)}
      </text>

      {/* Neon hands */}
      <g filter={`url(#${p}mxglow)`}>
        <g transform={`rotate(${(h % 12) * 30 + m * 0.5} 100 100)`}>
          <line x1="100" y1="108" x2="100" y2="58" stroke="#00ff66" strokeWidth="5" strokeLinecap="round" />
        </g>
        <g transform={`rotate(${m * 6} 100 100)`}>
          <line x1="100" y1="112" x2="100" y2="32" stroke="#7dffa8" strokeWidth="3.2" strokeLinecap="round" />
        </g>
        <g transform={`rotate(${s * 6} 100 100)`}>
          <line x1="100" y1="118" x2="100" y2="22" stroke="#eafff0" strokeWidth="1.2" strokeLinecap="round" />
          <circle cx="100" cy="26" r="2.6" fill="#fff" />
        </g>
      </g>

      {/* Center cap */}
      <circle cx="100" cy="100" r="5.4" fill="#021006" stroke="#00ff66" strokeWidth="2" />
      <circle cx="100" cy="100" r="1.8" fill="#00ff66" />
    </svg>
  );
};

/* =====================================================================
   FACE 4: CLASSIC 20TH CENTURY WALL CLOCK (static, no animation)
   ===================================================================== */
const ClassicFace = ({ h, m, s, p }) => {
  const sans = "'Helvetica Neue', Helvetica, Arial, sans-serif";

  return (
    <svg viewBox="0 0 200 200" className="w-16 h-16 lg:w-20 lg:h-20 overflow-visible">
      <defs>
        <linearGradient id={`${p}cbezel`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3f3f3f" />
          <stop offset="0.5" stopColor="#0c0c0c" />
          <stop offset="1" stopColor="#2c2c2c" />
        </linearGradient>
        <linearGradient id={`${p}cchrome`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f7f7f7" />
          <stop offset="0.35" stopColor="#8f8f8f" />
          <stop offset="0.65" stopColor="#ececec" />
          <stop offset="1" stopColor="#6b6b6b" />
        </linearGradient>
        <radialGradient id={`${p}cdial`} cx="0.5" cy="0.42" r="0.62">
          <stop offset="0" stopColor="#fffdf6" />
          <stop offset="0.75" stopColor="#f3edd9" />
          <stop offset="1" stopColor="#e2d9bd" />
        </radialGradient>
        <linearGradient id={`${p}cgloss`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="rgba(255,255,255,0.35)" />
          <stop offset="1" stopColor="rgba(255,255,255,0)" />
        </linearGradient>
        <clipPath id={`${p}cclip`}>
          <circle cx="100" cy="100" r="86.5" />
        </clipPath>
        <filter id={`${p}chand`} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="1.4" dy="2.4" stdDeviation="1.5" floodColor="#000" floodOpacity="0.35" />
        </filter>
      </defs>

      {/* Bakelite bezel + chrome ring */}
      <circle cx="100" cy="100" r="98" fill={`url(#${p}cbezel)`} stroke="#000" strokeWidth="1" />
      <circle cx="100" cy="100" r="92" fill={`url(#${p}cchrome)`} />
      <circle cx="100" cy="100" r="88" fill="#121212" />

      {/* Dial */}
      <circle cx="100" cy="100" r="86.5" fill={`url(#${p}cdial)`} />

      {/* Railroad minute track */}
      <circle cx="100" cy="100" r="82" fill="none" stroke="#1a1a1a" strokeWidth="0.8" />
      <circle cx="100" cy="100" r="78" fill="none" stroke="#1a1a1a" strokeWidth="0.8" />
      {Array.from({ length: 60 }).map((_, i) => (
        <line
          key={i}
          x1="100" y1="18" x2="100" y2={i % 5 === 0 ? 26 : 22}
          stroke="#161616"
          strokeWidth={i % 5 === 0 ? 2.2 : 0.9}
          transform={`rotate(${i * 6} 100 100)`}
        />
      ))}

      {/* Arabic numerals */}
      {Array.from({ length: 12 }).map((_, i) => {
        const n = i === 0 ? 12 : i;
        const a = (i * 30 * Math.PI) / 180;
        return (
          <text
            key={n}
            x={100 + Math.sin(a) * 62}
            y={100 - Math.cos(a) * 62 + 7}
            textAnchor="middle"
            fontSize="20"
            fontWeight="700"
            fontFamily={sans}
            fill="#141414"
          >
            {n}
          </text>
        );
      })}


      {/* Hands */}
      <g filter={`url(#${p}chand)`}>
        {/* Hour (dauphine style with lume strip) */}
        <g transform={`rotate(${(h % 12) * 30 + m * 0.5} 100 100)`}>
          <path d="M100 50 L106 94 L103 108 L97 108 L94 94 Z" fill="#111" />
          <path d="M100 60 L102.6 92 L97.4 92 Z" fill="#efe8cc" />
        </g>
        {/* Minute */}
        <g transform={`rotate(${m * 6} 100 100)`}>
          <path d="M100 26 L104.5 96 L102.5 112 L97.5 112 L95.5 96 Z" fill="#111" />
          <path d="M100 38 L102.2 94 L97.8 94 Z" fill="#efe8cc" />
        </g>
        {/* Red sweep second hand with counterweight */}
        <g transform={`rotate(${s * 6} 100 100)`}>
          <line x1="100" y1="124" x2="100" y2="20" stroke="#c8102e" strokeWidth="1.3" strokeLinecap="round" />
          <line x1="100" y1="100" x2="100" y2="124" stroke="#c8102e" strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="100" cy="36" r="3.6" fill="#c8102e" />
        </g>
      </g>

      {/* Center cap */}
      <circle cx="100" cy="100" r="5.4" fill="#c8102e" stroke="#7a0a1b" strokeWidth="0.7" />
      <circle cx="100" cy="100" r="1.7" fill="#111" />

      {/* Glass reflection */}
      <g clipPath={`url(#${p}cclip)`}>
        <ellipse
          cx="78" cy="56" rx="48" ry="24"
          transform="rotate(-28 78 56)"
          fill={`url(#${p}cgloss)`}
        />
      </g>
    </svg>
  );
};

/* =====================================================================
   ANALOG CLOCK (same time math as before, now picks a face)
   ===================================================================== */
const AnalogClock = ({ tz, label, face = 'cuckoo' }) => {
  const time = new Date(new Date().toLocaleString("en-US", { timeZone: tz }));
  const s = time.getSeconds();
  const m = time.getMinutes();
  const h = time.getHours();

  const p = `ck${tz.replace(/[^a-zA-Z]/g, '')}-`;

  return (
    <div className="scale-125 lg:scale-150">
      <div className="scale-150 lg:scale-150 flex flex-col items-center gap-2">
        <style>{CLOCK_CSS}</style>

        {face === 'minimal' && <MinimalFace h={h} m={m} s={s} p={p} />}
        {face === 'matrix' && <MatrixFace h={h} m={m} s={s} p={p} />}
        {face === 'classic' && <ClassicFace h={h} m={m} s={s} p={p} />}
        {face !== 'minimal' && face !== 'matrix' && face !== 'classic' && (
          <CuckooFace h={h} m={m} s={s} p={p} />
        )}

        <span className="text-[9px] font-bold text-gray-500 uppercase tracking-widest">
          {label.split('/')[1].replace(/_/g, ' ')}
        </span>
      </div>
    </div>
  );
};


const OverlayItem = ({ 
  className = "",
  title,
  description,
  price,
  bgColor,
  positionX = 0,
  positionY = 0,
  positionZ = 0,
  rotationX = 0,
  rotationY = 0,
  rotationZ = 0,
  distanceFactor = 0.4,        // ← new prop, default 0.4
  parentGroupRef, 
  registerOverlayReset,
  section,
  id,                    
  activeOverlay,
  setActiveOverlay,
  setSection,
  jumpToSection,
  projectIndex = null,
  goToSection = 1,    // <— DEFAULT: go to section 1

  device,
  src,
  hideTriggerButton = false,   // ← NEW PROP hides view service button for contact page
  ...props
}) => {
  const { camera, gl } = useThree();
const groupRef = useRef(); // Ref for the THREE.Group
// const initialCameraState = useRef({ position: null, quaternion: null });
const [showContent, setShowContent] = useState(false); // State to control visibility
const [isClickable, setIsClickable] = useState(true); //prevent bug when going reseting while animation runs
const [windowPos, setWindowPos] = useState({ x: 0, y: 0 });
const overlayRef = useRef(null); 

 const isMobileOrTablet = device === "mobile" || device === "tablet";

const isActive = activeOverlay.includes(id);
const isAnyOpen = activeOverlay.length > 0;
const [isFullscreen, setIsFullscreen] = useState(false);
const [isEnlarged, setIsEnlarged] = useState(false);

const htmlOffset = useRef({ x: 0, y: 0 });
const dragOffset = useRef({ x: 0, y: 0 });
const isDragging = useRef(false);
const lastPos = useRef({ x: 0, y: 0 });
const velocity = useRef({ x: 0, y: 0 });
const lastTimestamp = useRef(0);
// const isVisible = section !== 3;
// const isVisible = id === "freeQ" 
//   ? (section === 0 || section === 1) // FreeQ stays visible through sections 0 and 1
//   : (section !== 0 && section !== 3); 
const isVisible = id === "freeQ"
  ? (section === 0 || section === 1) // freeQ always stays visible through sections 0 and 1
  : (id === "contactWindow" || id === "notes") && !isMobileOrTablet
    ? (section === 0 || section === 1) // contactWindow and notes only use this on desktop
    : (section !== 0 && section !== 3); // default rule for mobile/tablet or other IDs
const friction = 0.92; // momentum decay
const user = useStore((state) => state.user);


//notes
const { notes: notesMap, boardList, addBoard, removeBoard, addNote, removeNote, renameBoard, lastUpdated   } = useStore();
  const [inputs, setInputs] = useState({});
const [newlyCreatedId, setNewlyCreatedId] = useState(null);
  const handleInputChange = (id, value) => {
    setInputs(prev => ({ ...prev, [id]: value }));
  };

  const handleFileNotesUpload = async (e, containerId) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
      const text = await file.text();
      // Compression Stream API
      const stream = new Blob([text]).stream();
      const compressedStream = stream.pipeThrough(new CompressionStream('gzip'));
      const compressedBlob = await new Response(compressedStream).blob();
      
      // Decompress for display
      const decompressedStream = compressedBlob.stream().pipeThrough(new DecompressionStream('gzip'));
      const finalResult = await new Response(decompressedStream).text();

      await addNote(containerId, finalResult);
      alert(`Compressed file (${compressedBlob.size} bytes) imported!`);
    } catch (err) {
      console.error("Compression failed:", err);
    }
  };

  const displayName = user?.displayName || user?.email?.split('@')[0] || "Unknown User";

  
  const BOARD_THEMES = [
  { bg: "bg-blue-50", border: "border-blue-400", text: "text-blue-600", hover: "hover:bg-blue-400" },
  { bg: "bg-green-50", border: "border-green-400", text: "text-green-600", hover: "hover:bg-green-400" },
  { bg: "bg-purple-50", border: "border-purple-400", text: "text-purple-600", hover: "hover:bg-purple-400" },
  { bg: "bg-pink-50", border: "border-pink-400", text: "text-pink-600", hover: "hover:bg-pink-400" },
  { bg: "bg-orange-50", border: "border-orange-400", text: "text-orange-600", hover: "hover:bg-orange-400" },
];



// music
const { 
  volume, setVolume, 
  isShuffled, toggleShuffle, 
  repeatMode, toggleRepeat,
  isPlaying, togglePlay,
  currentTime, duration,
  playingPlaylist,
toggleMute,
} = useStore();


// Formatting helper: 0:00
const formatTime = (time) => {
  const min = Math.floor(time / 60);
  const sec = Math.floor(time % 60);
  return `${min}:${sec < 10 ? '0' : ''}${sec}`;
};


// Music Upload
const [isUploading, setIsUploading] = useState(false);
const [isProcessing, setIsProcessing] = useState(false);
const fileInputRef = useRef(null);



const handleFileUpload = async (event) => {
  const file = event.target.files[0];
  const user = useStore.getState().user;

  if (!user || !file) return;

  // 1. Size Validation (30MB Limit)
  const MAX_SIZE_MB = 30;
  const MAX_SIZE_BYTES = MAX_SIZE_MB * 1024 * 1024;

  if (file.size > MAX_SIZE_BYTES) {
    alert(`File is too large! Maximum size allowed is ${MAX_SIZE_MB}MB.`);
    event.target.value = null; 
    return;
  }

  // 2. Extract Metadata (Bypass Prompts)
  // Wrap jsmediatags in a Promise so we can use 'await'
const metadata = await new Promise((resolve) => {
    jsmediatags.read(file, {
      onSuccess: (tag) => {
        resolve({
          title: tag.tags.title || "",
          artist: tag.tags.artist || ""
        });
      },
      onError: () => resolve({ title: "", artist: "" })
    });
  });

  // 3. Smart Naming Logic
  // Priority: 1. Metadata Title -> 2. Filename (no extension) -> 3. "Unknown Title"
  const fileNameCleaned = decodeURI(file.name).replace(/\.[^/.]+$/, "").replace(/_/g, " "); // Removes .mp3, .wav, etc.
  
  const songTitle = metadata.title || fileNameCleaned || "Unknown Title";
  const artistName = metadata.artist || "Unknown Artist";

  
  if (!songTitle || !artistName) {
    alert("Title and Artist are required!");
    return;
  }
  setIsUploading(true);
  console.log(`Uploading: ${songTitle} by ${artistName}`);


  try {
    // 2. Create Storage Reference (Using your specific user path)
    const fileRef = ref(storage, `users/${user.uid}/music/${Date.now()}_${file.name}`);
    
    // 3. Upload to Firebase Storage
    const snapshot = await uploadBytes(fileRef, file);
    
    setIsUploading(false);
    setIsProcessing(true); // Switch to "Optimizing Bitrate" mode

const checkStatus = setInterval(async () => {
  try {
    const freshRef = ref(storage, snapshot.ref.fullPath);
    
    // THE FIX: Adding a custom 'cacheControl' request or using a fresh fetch
    // Firebase doesn't have a 'force-refresh' flag on getMetadata, 
    // but re-creating the ref and checking customMetadata usually works.
    // debug
      const metadata = await getMetadata(freshRef);
      console.log("FULL METADATA OBJECT:", metadata); // Add this!

    console.log("Checking Metadata for:", freshRef.name);
    console.log("Custom Metadata Found:", metadata.customMetadata);

    if (metadata.customMetadata?.isCompressed === "true") {
      console.log("SUCCESS: Metadata detected!");
      clearInterval(checkStatus);
      
      // Get the final URL
      const permanentUrl = await getDownloadURL(freshRef);
      
      const newTrack = {
        title: songTitle,
        artist: artistName,
        url: permanentUrl,
      };

      // Update Zustand
      const activePlaylist = useStore.getState().activePlaylist;
      await useStore.getState().addTrackToPlaylist(activePlaylist, newTrack);

      setIsProcessing(false);
      alert("Success! File optimized and added to library.");
    }
  } catch (e) {
    console.log("Metadata not ready yet...");
  }
}, 3000);
    // Timeout safety: if server takes longer than 90s
    setTimeout(() => {
      if (isProcessing) {
        clearInterval(checkStatus);
        setIsProcessing(false);
        alert("Server is taking longer than usual. Check your library in a minute.");
      }
    }, 90000);

  } catch (error) {
    console.error("Upload error:", error);
    setIsUploading(false);
    setIsProcessing(false);
    alert("Upload failed. Check console for details.");
  }
};


//login page
const [view, setView] = useState("login"); // "login" or "reset", or "signup"
const [email, setEmail] = useState("");
const [password, setPassword] = useState("");
const [signupPassword, setSignupPassword] = useState("");
const [showTermsModal, setShowTermsModal] = useState(false);
const getStrength = (pw) => {
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9!@#$%^&*]/.test(pw)) score++;
  return score; // Returns 0, 1, 2, or 3
};
const strength = getStrength(signupPassword);

const login = useStore((state) => state.login);
const signup = useStore((state) => state.signup);
const resetPassword = useStore((state) => state.resetPassword);
const logout = useStore((state) => state.logout);
const [showPassword, setShowPassword] = useState(false);

const onLoginSubmit = async (e) => {
  e.preventDefault();
  await login(email.trim(), password);
};

const onSignupSubmit = async (e) => {
  e.preventDefault();

  const finalEmail = email.trim();
  const finalPassword = signupPassword.trim();

  if (!finalEmail) return alert("Please enter your email address");
  if (!finalPassword) return alert("Please enter a password");
  if (strength < 3) return alert("Please meet all password requirements");

  await signup(finalEmail, finalPassword);
};


const onResetSubmit = async (e) => {
  e.preventDefault();
  await resetPassword(email);
  setView("login");
};

const resetFormFields = () => {
  setFullName("");
  setContactMethod("");
  setServiceType("");
  setCityState("");
  setZipCode("");
  setEmail("");
  setPhone("");
  setErrors({});
};






  const originalCameraState = useRef({
    position: null,
    quaternion: null
  });

  // Capture the original camera position/rotation exactly once
  useEffect(() => {
    if (!originalCameraState.current.position) {
      originalCameraState.current = {
        position: camera.position.clone(),
        quaternion: camera.quaternion.clone(),
      };
      console.log("Original scene camera saved:", originalCameraState.current.position.toArray());
    }
  }, [camera]);
useEffect(() => {
  if (props.registerOverlayReset) {
    props.registerOverlayReset(() => {
      setShowContent(false);
      setIsClickable(true);
      setCameraTarget(null);
      // Also run the local smooth reset if needed
      handleResetClick({ stopPropagation: () => {} });
    });
  }
}, [props.registerOverlayReset]);

const handleButtonClick = (e) => {
  if (!isClickable) return;
  e.stopPropagation();

  // NEW: If this is the Free Quote button, send user to section 1
  if (id === "freeQ") {
    jumpToSection(goToSection);
  }

  setActiveOverlay(prev => {
    // MOBILE/TABLET LOGIC: Close everything else and only open this one
    // if (isMobileOrTablet) {
    //   return [id]; 
    // }

    // DESKTOP LOGIC: Keep the stacking behavior
    if (prev.includes(id)) {
      return [...prev.filter(item => item !== id), id];
    }
    return [...prev, id];
  });
};

const handleResetClick = (e) => {
  e.stopPropagation();

  setActiveOverlay(prev => prev.filter(openId => openId !== id));

  setShowContent(false);
  setTimeout(() => setIsClickable(true), 300); // re-enable after animation
};
const handleDragStart = (e) => {
  console.log(e.target);

  e.stopPropagation();
  isDragging.current = true;

  lastPos.current = { x: e.clientX, y: e.clientY };
  velocity.current = { x: 0, y: 0 };
  lastTimestamp.current = performance.now();

  document.addEventListener("pointermove", handleDragMove);
  document.addEventListener("pointerup", handleDragEnd);
};
const handleDragMove = (e) => {
  if (!isDragging.current) return;

  const now = performance.now();
  const dt = now - lastTimestamp.current;

  const dx = e.clientX - lastPos.current.x;
  const dy = e.clientY - lastPos.current.y;

  setWindowPos((prev) => ({
    x: prev.x + dx,
    y: prev.y + dy,
  }));

  velocity.current = {
    x: dx / dt,
    y: dy / dt,
  };

  lastPos.current = { x: e.clientX, y: e.clientY };
  lastTimestamp.current = now;
};
const handleDragEnd = () => {
  isDragging.current = false;

  document.removeEventListener("pointermove", handleDragMove);
  document.removeEventListener("pointerup", handleDragEnd);

  requestAnimationFrame(mobileMomentum);
};


const mobileMomentum = () => {
  if (isDragging.current) return;

  const speed = Math.abs(velocity.current.x) + Math.abs(velocity.current.y);

  if (speed > 0.5) {
    setWindowPos(prev => ({
      x: prev.x + velocity.current.x * 16,
      y: prev.y + velocity.current.y * 16,
    }));

    velocity.current.x *= friction;
    velocity.current.y *= friction;

    requestAnimationFrame(mobileMomentum);
  } else {
    snapBackIntoBounds();
  }
};

const snapBackIntoBounds = () => {
  if (!overlayRef.current) return;

  const el = overlayRef.current;
  const rect = el.getBoundingClientRect();
  const padding = 20;

  setWindowPos(prev => {
    let x = prev.x;
    let y = prev.y;

    if (rect.left < padding) x += padding - rect.left;
    if (rect.right > window.innerWidth - padding) x -= rect.right - (window.innerWidth - padding);
    if (rect.top < padding) y += padding - rect.top;
    if (rect.bottom > window.innerHeight - padding) y -= rect.bottom - (window.innerHeight - padding);

    return { x, y };
  });

};
const inputRef = useRef({}); // We use an object to store refs for multiple boards

useEffect(() => {
  const handleResize = () => {
    if (showContent) snapBackIntoBounds();
  };
  window.addEventListener("resize", handleResize);
  return () => window.removeEventListener("resize", handleResize);
}, [showContent]);



// const showViewButton = section === 0 
//   ? (id === "freeQ" && !isActive) 
//   : (hideTriggerButton 
//       ? false 
//       // NEW: If mobile/tablet AND something is open, hide ALL trigger buttons
//       // : (isMobileOrTablet && isAnyOpen ? false : !isActive)
//       // NEW: Simply check if this specific overlay is active
//       : !isActive
//     );
const showViewButton = section === 0 
  ? (id === "freeQ" && !isActive) 
  : (isAnyOpen 
      ? false 
      : !isActive
    );


const FreeQuoteButton = ({ onClick, isClickable }) => {
  return (
       <div
      className="
             
              relative group scale-110 xl:scale-50  "
      style={{ pointerEvents: isClickable ? "auto" : "none", opacity: isClickable ? 1 : 0.5,  zIndex: "1",}}
    >
      <button
        className="relative inline-block p-px font-bold text-white rounded-2xl shadow-2xl cursor-pointer transition-all duration-300 ease-in-out hover:scale-100 active:scale-90
                bg-transparent
                   "
                     //  bg-gradient-to-r from-blue-600 via-cyan-500 to-teal-600
                  //  hover:from-blue-500 hover:via-cyan-400 hover:to-teal-500
                  //  shadow-cyan-700 hover:shadow-cyan-500
        onClick={onClick}
        onPointerDown={(e) => e.stopPropagation()}
        style={{ cursor: isClickable ? "pointer" : "not-allowed" }}
      >
        {/* Glow effect (kept exactly the same) */}
        <span className="absolute inset-0 rounded-2xl bg-gradient-to-r from-cyan-400 via-blue-500 to-teal-600 p-[3px] -m-px opacity-70 blur-md group-hover:opacity-100 group-hover:blur-lg transition-all duration-500"></span>

        {/* Inner button content container */}
        <span className="relative block px-1 py-1 pb-1 lg:py-3 lg:pb-3 rounded-2xl bg-transparent overflow-hidden xl:scale-110">
          <div className="relative w-[450px] h-[450px]  xl:w-[1000px] xl:h-[720px] flex items-center justify-center">
            {/* <svg className="w-24 h-24 md:h-36 md:w-36 lg:w-48 lg:h-48" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M32 8L38 24H54L40 34L46 50L32 40L18 50L24 34L10 24H26L32 8Z" 
                    fill="#fbbf24" stroke="#f59e0b" strokeWidth="3"
                    className="transition-all duration-500 group-hover:fill-nuetral- group-hover:scale-110"/>
              <path d="M20 44C22 40, 26 40, 28 44" stroke="#fcd34d" strokeWidth="4" strokeLinecap="round"/>
              <path d="M36 44C38 40, 42 40, 44 44" stroke="#fcd34d" strokeWidth="4" strokeLinecap="round"/>
            </svg> */}
             {/* {section === 0 && (
         <svg className="w-24 h-24 md:h-36 md:w-36 lg:w-48 lg:h-48" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M32 8L38 24H54L40 34L46 50L32 40L18 50L24 34L10 24H26L32 8Z" 
                    fill="#fbbf24" stroke="#f59e0b" strokeWidth="3"
                    className="transition-all duration-500 group-hover:fill-nuetral- group-hover:scale-110"/>
              <path d="M20 44C22 40, 26 40, 28 44" stroke="#fcd34d" strokeWidth="4" strokeLinecap="round"/>
              <path d="M36 44C38 40, 42 40, 44 44" stroke="#fcd34d" strokeWidth="4" strokeLinecap="round"/>
            </svg> 
)} */}

{/* teddy bear  */}
             {section !== 0 && (

        <span className="relative block px-1 py-1 pb-1 lg:py-3 lg:pb-3 rounded-2xl bg-transparent overflow-hidden ">
          <div className="relative w-[420px] h-[500px] lg:w-[620px] lg:h-[750px] flex items-center justify-center">
            {/* Full-cover video */}
            <img src="./textures/teddyBear.png" alt="Teddy Icon" className="w-[100vw] h-auto object-contain" />

          </div>
        </span>
)}

            {section === 0 && (
  <span className="text-6xl md:text-7xl lg:text-8xl font-bold lg:pb-4 lg:pt-1 md:pb-5 md:pt-2 pb-2 pt-1 pl-3 tracking-wider text-white">
    {user ? "Explore" : "Login"}
  </span>
)}

          </div>
        </span>
      </button>
    </div>
  );
};
const ServiceWindowButton = ({ onClick, isClickable }) => {
  return (
    <div
      className="
             
              relative group scale-100 xl:scale-75  "
// og 
    //  style={{ pointerEvents: isClickable ? "auto" : "none", opacity: isClickable ? 1 : 0,  zIndex: "10",}}
  //  2nd
    //  style={{ pointerEvents: isClickable ? "none" : "none", opacity: isClickable ? 0 : 0,  zIndex: "0",}}
    style={{ pointerEvents: "none", opacity: 0, zIndex: 0 }}
    
    >
      <button
        className="relative inline-block p-px font-bold text-white rounded-2xl shadow-2xl cursor-pointer transition-all duration-300 ease-in-out hover:scale-100 active:scale-90
                bg-transparent
                   "
                     //  bg-gradient-to-r from-blue-600 via-cyan-500 to-teal-600
                  //  hover:from-blue-500 hover:via-cyan-400 hover:to-teal-500
                  //  shadow-cyan-700 hover:shadow-cyan-500
        onClick={onClick}
        onPointerDown={(e) => e.stopPropagation()}
        style={{ cursor: isClickable ? "pointer" : "not-allowed" }}
      >
        {/* Glow effect (kept exactly the same) */}
        <span className="absolute inset-0 rounded-xl bg-gradient-to-r from-cyan-400 via-blue-500 to-teal-600 p-[3px] -m-px opacity-70 blur-md group-hover:opacity-100 group-hover:blur-lg transition-all duration-500"></span>

        {/* Inner button content container */}
        <span className="relative block px-1 py-1 pb-1 lg:py-3 lg:pb-3 rounded-2xl bg-transparent overflow-hidden ">
          <div className="relative w-[420px] h-[350px] flex items-center justify-center">
            {/* Full-cover video */}
            <img src="./textures/music.svg" alt="Music Icon" className="w-4/5 h-auto object-contain" />

          </div>
        </span>
      </button>
    </div>
  );
};




// --- FOCUS TIMER & CLOCK LOGIC ---


  
const [timerSeconds, setTimerSeconds] = useState(300); // 5 mins in seconds
const [timerIsRunning, setTimerIsRunning] = useState(false);
const [currentSystemTime, setCurrentSystemTime] = useState(new Date());

// A. Digital Clock Effect (Updates every second)
// useEffect(() => {
//   const clockInterval = setInterval(() => setCurrentSystemTime(new Date()), 1000);
//   return () => clearInterval(clockInterval);
// }, []);

// A. Analog Clock Effect (Updates every second)
useEffect(() => {
  const clockInterval = setInterval(() => setCurrentSystemTime(new Date()), 1000);
  return () => clearInterval(clockInterval);
}, []);
// B. Accurate Focus Timer (Calculates delta to avoid tab-throttling drift)
useEffect(() => {
  let interval;
  if (timerIsRunning && timerSeconds > 0) {
    const startTime = Date.now();
    const initialSeconds = timerSeconds;

    interval = setInterval(() => {
      const delta = Math.floor((Date.now() - startTime) / 1000);
      const nextSeconds = Math.max(0, initialSeconds - delta);
      setTimerSeconds(nextSeconds);

      if (nextSeconds === 0) {
        setTimerIsRunning(false);
        clearInterval(interval);
      }
    }, 100); 
  }
  return () => clearInterval(interval);
}, [timerIsRunning]);

// C. Helper to format seconds into MM:SS
const formatTimerDisplay = (totalSeconds) => {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};
// D. Browser Tab Title Update
useEffect(() => {
  if (timerIsRunning && timerSeconds > 0) {
    document.title = `(${formatTimerDisplay(timerSeconds)}) Focus Timer`;
  } else {
    document.title = "SirMurOS"; // Reverts to default when stopped
  }
}, [timerSeconds, timerIsRunning]);



// --- CLOCK FORMAT & HOLD LOGIC ---
const [is24Hour, setIs24Hour] = useState(true); 
const [showMainClockMenu, setShowMainClockMenu] = useState(false);


// const handleMainClockDoubleClick = () => {
//   setShowMainClockMenu(!showMainClockMenu);
// };


// working timezones
// --- ANALOG CLOCK & TIMEZONE STATE ---
// --- UNIQUE CLOCK HOLD LOGIC ---
const [tzLeft, setTzLeft] = useState('America/Chicago'); // CST
const [tzRight, setTzRight] = useState('Europe/Paris');   // CET
const [activeClockSide, setActiveClockSide] = useState(null); // 'left' or 'right'
const [isChangingTz, setIsChangingTz] = useState(false);  
//new11/27/26
const [clockFaceLeft, setClockFaceLeft] = useState('cuckoo');
const [clockFaceRight, setClockFaceRight] = useState('cuckoo');
const [isChangingFace, setIsChangingFace] = useState(false);
//
const TIMEZONES = [
  // --- NORTH AMERICA ---
  { label: "MST (Denver)", value: "America/Denver" },
  { label: "CST (Chicago)", value: "America/Chicago" },
  { label: "EST (New York)", value: "America/New_York" },
  { label: "PST (Los Angeles)", value: "America/Los_Angeles" },

  // --- EUROPE ---
  { label: "GMT (London)", value: "Europe/London" },
  { label: "CET (Berlin)", value: "Europe/Paris" },
  { label: "MSK (Moscow)", value: "Europe/Moscow" },

  // --- AFRICA ---
  { label: "EET (Cairo)", value: "Europe/Athens" },
  { label: "WAT (Lagos)", value: "Africa/Lagos" },
  { label: "SAST (Johannesburg)", value: "Africa/Johannesburg" },
  { label: "EAT (Nairobi)", value: "Africa/Nairobi" },

  // --- ASIA & OCEANIA ---
  { label: "GST (Dubai)", value: "Asia/Dubai" },
  { label: "IST (Mumbai)", value: "Asia/Kolkata" },
  { label: "SGT (Singapore)", value: "Asia/Singapore" },
  { label: "JST (Tokyo)", value: "Asia/Tokyo" },
  { label: "AEST (Sydney)", value: "Australia/Sydney" }
];


const handleClockDoubleClick = (side) => {
  setActiveClockSide(side);
};


// new 11/27/26
// --- WEATHER FLIP / FORECAST ---
const [weatherExpanded, setWeatherExpanded] = useState(false);
const [weatherPanelTall, setWeatherPanelTall] = useState(false); // panel grows early, shrinks mid-flip
const [weatherFlipPhase, setWeatherFlipPhase] = useState('idle'); // 'idle' | 'out' | 'in'
const [weatherSize, setWeatherSize] = useState({ w: 0, h: 0, pad: 48 });
const weatherCardRef = useRef(null);
const weatherPanelRef = useRef(null);
const weatherForecast = useMemo(() => buildMockForecast(), []);

const handleWeatherFlip = () => {
  if (weatherFlipPhase !== 'idle') return;
  if (!weatherExpanded && weatherCardRef.current) {
    const rect = weatherCardRef.current.getBoundingClientRect();
    const isLg = window.matchMedia('(min-width: 1024px)').matches;
    const panelW = weatherPanelRef.current ? weatherPanelRef.current.clientWidth - 16 : Infinity;

    setWeatherSize({
      w: isLg ? Math.min(Math.round(rect.width * 1.8), panelW) : panelW,
      // desktop: exactly 200% of the card. Mobile / under lg: the card stacks
      // its list + details vertically, so give it a taller minimum.
      h: isLg
        ? Math.round(rect.height * 2.4)
        : Math.min(Math.max(Math.round(rect.height * 2), 670), 790),
      pad: isLg ? 72 : 196, // breathing room above/below the card inside the panel
    });
    setWeatherPanelTall(true); // start growing the panel right away
  }
  setWeatherFlipPhase('out');
};

const handleWeatherFlipEnd = (e) => {
  if (e.target !== e.currentTarget) return;
  if (!e.animationName.startsWith('wx-flip')) return;
  if (weatherFlipPhase === 'out') {
    if (weatherExpanded) setWeatherPanelTall(false); // collapsing: shrink panel as the weather card flips back in
    setWeatherExpanded((v) => !v);
    setWeatherFlipPhase('in');
  } else if (weatherFlipPhase === 'in') {
    setWeatherFlipPhase('idle');
  }
};



const [isScrolled, setIsScrolled] = React.useState(false);

const handleScroll = (e) => {
  const scrollTop = e.target.scrollTop;
  
  // Only shrink if scrolled more than 50px
  // Only expand if scrolled back up to almost the very top (under 10px)
  if (scrollTop > 50 && !isScrolled) {
    setIsScrolled(true);
  } else if (scrollTop < 10 && isScrolled) {
    setIsScrolled(false);
  }
};
  return (
    <group
      ref={groupRef}
      position={[positionX, positionY, positionZ]}
      rotation={[rotationX, rotationY, rotationZ]}
    >
     
     
     
        <Html
            style={{
           
            width: "100%",
            height: "100%",
    pointerEvents: "auto",   
          }}
          transform={false}
          center
          distanceFactor={distanceFactor}
          occlude={false}
          className={className}   

          portal={{ 
  current: id === "freeQ" 
    ? document.getElementById("freeq-portal-root") 
    : id === "contactWindow" 
      ? document.getElementById("contact-portals-root") 
    : id === "notes" // ADD THIS SPECIFIC CHECK
              ? document.getElementById("notes-portal-root") 
              : document.getElementById("overlay-portals-root")}}
        > 


        <div
        style={{
          
          pointerEvents: isVisible ? "auto" : "none",
          opacity: isVisible ? 1 : 0,
          transition: "opacity 0.6s ease",
          transitionDelay: isVisible ? "0s" : "0.2s",
          // width: "100vw",
          // height: "100vh",
          position: "fixed",
          top: 0,
          left: 0,
          
        }}
      >


{/*               bg-white rounded-lg shadow-2xl border border-gray-700  overflow-y-auto 
                   min-h-[220vh]  lg:min-h-[90vh] lg:max-h-[100vh]
                   w-[240vw] h-[240vw] md:h-[200vw] max-w-[1000px] md:max-w-[1200px] lg:w-[70vw] lg:max-w-[1800px] */}
                  
          <div className="text-sm w-full relative" style={{ pointerEvents: isVisible ? "auto" : "none" }}>
              {isActive && (
                <div
                ref={overlayRef}
             
                className={`overlay-window ${className} custom-scrollbar 
           ${isFullscreen 
      ? 'overflow-hidden' // Remove huge sizing when minimized
      : 'bg-white shadow-2xl border border-gray-700 overflow-y-auto min-h-[210vh] lg:min-h-[90vh] lg:max-h-[100vh] w-[240vw] h-[205vw] md:h-[220vw] max-w-[1000px] md:max-w-[1200px] lg:w-[70vw] lg:max-w-[1800px]' 
    }
                  
                  `}
                  onScroll={handleScroll} 
                  onPointerDown={isVisible ? handleDragStart : undefined}


                    style={{
                    position: "absolute",
                    left: windowPos.x,
                    top: windowPos.y,
// WIDTH LOGIC
width: isFullscreen 
  ? "600px" 
  : isEnlarged 
    ? (isMobileOrTablet ? "160vw" : "95vw")  // Enlarged size
    : (isMobileOrTablet ? "210vw" : "122vw"), // Normal size

// HEIGHT LOGIC
height: isFullscreen 
  ? "12vh"  
  : isEnlarged 
    ? "60vh"  // Enlarged size
    : (isMobileOrTablet ? "60vh" : "110vh"),

// MAX WIDTH LOGIC
maxWidth: isFullscreen 
  ? "90vw" 
  : isEnlarged 
    ?(isMobileOrTablet ? "180vw" : "80vw") 
    : (isMobileOrTablet ? "240vw" : "122vw"),

// MAX HEIGHT LOGIC
maxHeight: isFullscreen 
  ? "auto" 
  : isEnlarged 
    ? "60vh" 
    : (isMobileOrTablet ? "60vh" : "110vh"),

  // width: isFullscreen 
  //   ? "600px" // Fullscreen size
  //   : (isMobileOrTablet ? "230vw" : "100vw"), // Mobile vs Desktop window

  // // HEIGHT LOGIC
  // height: isFullscreen 
  //   ? "auto" 
  //   : (isMobileOrTablet ? "120vh" : "110vh"),

  // // MAX WIDTH LOGIC
  // maxWidth: isFullscreen 
  //   ? "90vw" 
  //   : (isMobileOrTablet ? "240vw" : "120vw"),

  // // MAX HEIGHT LOGIC
  // maxHeight: isFullscreen 
  //   ? "none" 
  //   : (isMobileOrTablet ? "120vh" : "120vh"),
                    transition: isDragging.current ? "none" : "transform 0.2s ease",
                    cursor: "default",
                    pointerEvents: isVisible ? "auto" : "none",  
                     userSelect: "none",
                     WebkitUserSelect: "none",
            }}
          >


        {/* <div className="flex p-4 lg:p-3 gap-2 bg-[#2a2a2a] overflow-hidden"> */}
        <div 
    className={`sticky top-0 z-[2147483639] flex items-center bg-[#2a2a2a] transition-all duration-300 ease-in-out
      ${isScrolled ? 'h-12 px-2 pt-2' : 'h-14 p-2 lg:p-2'} 
      `}
                  onPointerDown={isVisible ? handleDragStart : undefined}

style={{ 
    // 1. The "Glass" Base
    backgroundColor: "rgba(0, 0, 0, 0.9)", 
    backdropFilter: "blur(25px) saturate(150%) brightness(1.1)",
    WebkitBackdropFilter: "blur(25px) saturate(150%) brightness(1.1)",
    
    // 2. The "Bubble" Edge Effect
    // This creates a thin, bright top edge and a softer glow around the sides
    border: "1px solid rgba(255, 255, 255, 0.15)",
    boxShadow: `
      inset 0 1px 1px rgba(255, 255, 255, 0.3),   /* Top highlight */
      inset 0 -1px 20px rgba(255, 255, 255, 0.05), /* Subtle inner glow */
      0 10px 30px rgba(0, 0, 0, 0.2)               /* Outer depth */
    `,

    // 3. Shaping
    borderTopLeftRadius: "2px", 
    borderTopRightRadius: "2px",
    marginTop: "0px",
    top: "-1.5px",
  }}
  >
          <div className="flex gap-3  xl:gap-2 flex-shrink-0">
          <button onClick={(e) => {
    e.stopPropagation(); // Prevents dragging from triggering when closing
    handleResetClick(e);
  }}onPointerDown={(e) => e.stopPropagation()} // Prevents drag start on mouse down 
  style={{ pointerEvents: "auto" }} alt="CLOSE" title="CLOSE">
            <span className="bg-red-500 inline-block w-14 h-14 xl:w-10 xl:h-10 rounded-full hover:bg-red-700 transition"></span>
          
          </button>
          <button onClick={(e) => {
    e.stopPropagation(); // Prevents dragging from triggering when closing
    setIsFullscreen(prev => !prev);
    setIsEnlarged(false); // Turn off enlarge if minimizing
    setTimeout(() => snapBackIntoBounds(), 50);
  }} onPointerDown={(e) => e.stopPropagation()} // Prevents drag start on mouse down
  style={{ pointerEvents: "auto" }} alt="MINIMIZE" title="MINIMIZE">
            <span className="bg-yellow-500 inline-block w-14 h-14 xl:w-10 xl:h-10 rounded-full hover:bg-orange-400 transition"></span>
          
          </button>
          <button
           onClick={(e) => {
           e.stopPropagation(); 
    setIsEnlarged(prev => !prev);
    setIsFullscreen(false); // Ensure it's not in "Minimized" mode so content shows
    setTimeout(() => snapBackIntoBounds(), 50);
  }} onPointerDown={(e) => e.stopPropagation()} style={{ pointerEvents: "auto" }} title="MAXIMIZE">
            <span className="bg-green-500 inline-block w-14 h-14 xl:w-10 xl:h-10 rounded-full hover:bg-green-600 transition"></span>
          </button>
          </div>



          {/* 2. THE TITLE (Always shows, but changes size slightly for the bar) */}
          {!isScrolled && (
                        <h1 className={`font-bold transition-all duration-300 whitespace-nowrap  text-white
                ${isFullscreen 
                  ? 'lg:text-5xl md:text-3xl text-xl  pb-1 px-5  ' 
                  : 'lg:text-5xl md:text-3xl text-xl md:ml-10 ml-5 mt-1 pb-2 pr-2'
                }`}>
                {title}
              </h1>
            )}
              {/* 3. THE DESCRIPTION (Only shows when isFullscreen is FALSE) */}
              {!isFullscreen && !isScrolled && (
                <p className="lg:text-2xl text-lg text-gray-400 lg:mt-4 lg:ml-12 ml-4  line-clamp-3">
                  {description}
                </p>
              )}
                 
          
        </div>
        <div className="flex flex-col items-center justify-center gap-10"
        onPointerDown={isFullscreen && isVisible ? handleDragStart : undefined}
        >
{/* MAIN CONTENT: Only show if NOT fullscreen */}
          
  {!isFullscreen && (


          <div className="card__content w-full">
            {id === "freeQ" ?
// this is the window that is titled timeisjustaconstruct and what i would say is my dashboard


            (
  <div className="scale-100 lg:scale-110 flex flex-col lg:grid lg:grid-cols-2 gap-0 lg:gap-4 pb-2 h-full overflow-y-auto overscroll-x-none max-w-full box-border overflow-x-hidden w-full bg-black/70">
      {/* ============================================================
        GLOBAL WIDGETS SECTION (Visible to ALL users)
        ============================================================ */}
    

{/* PANEL 1: SYSTEM TIME + DUAL ANALOG */}
<div
  ref={weatherPanelRef}
  style={weatherPanelTall ? { minHeight: weatherSize.h + weatherSize.pad } : undefined}
  className="bg-black/70 p-16 lg:p-36 mx-2 lg:mx-24 mt-4 lg:mt-24 pt-36 lg:pt-64 pb-36 lg:pb-48 
   rounded-3xl border border-white/10 shadow-xl flex flex-col items-center justify-center text-center min-h-[250px] relative overflow-hidden  col-span-2 transition-[min-height] duration-300 ease-out"
>
  <style>{WEATHER_CSS}</style>
  {/* <h3 className="text-white font-bold mb-4 uppercase tracking-widest text-[10px] opacity-40">Global System Time</h3> */}
  
  <div className="flex items-center justify-around w-full gap-2"
  draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}
  >
    {/* LEFT ANALOG (With Second Hand) */}
    <div 
      className="cursor-pointer transition-transform active:scale-110 scale-150"
      onDoubleClick={() => handleClockDoubleClick('left')}
    >
      <AnalogClock tz={tzLeft} label={tzLeft} face={clockFaceLeft} />
    </div>

    {/* CENTER Weather WIDGET (double-click to flip) */}
    <div className="px-12 lg:px-0 ">
      <div
        ref={weatherCardRef}
        className={`w-fit touch-manipulation ${weatherExpanded ? 'invisible' : ''} ${
          !weatherExpanded && weatherFlipPhase === 'out' ? 'wx-flip-out' : ''
        } ${!weatherExpanded && weatherFlipPhase === 'in' ? 'wx-flip-in' : ''}`}
        onDoubleClick={handleWeatherFlip}
        onAnimationEnd={handleWeatherFlipEnd}
      >
        <div className="weather-card-full-cycle lg:w-[450px] w-[320px]">
          <div className="bg-dawn" />
          <div className="bg-day" />
          <div className="bg-night" />
          <div className="card-header header-dawn">
            <div className="title-group">
              <div className="status-text">Dawn</div>
              <div className="subtitle-text">Golden Hour</div>
            </div>
            <div className="temperature-text">25 C°</div>
          </div>
          <div className="card-header header-day">
            <div className="title-group">
              <div className="status-text">Day</div>
              <div className="subtitle-text">Clear Sky</div>
            </div>
            <div className="temperature-text">32 C°</div>
          </div>
          <div className="card-header header-night">
            <div className="title-group">
              <div className="status-text">Night</div>
              <div className="subtitle-text">Full Moon</div>
            </div>
            <div className="temperature-text">18 C°</div>
          </div>
          <div className="orbit-system">
            <div className="orbit-path" />
            <div className="celestial-pivot">
              <div className="celestial-body" />
            </div>
          </div>
        </div>
      </div>
    </div>

    {/* RIGHT ANALOG (With Second Hand) */}
    <div 
      className="cursor-pointer transition-transform active:scale-110 scale-150"
     onDoubleClick={() => handleClockDoubleClick('right')}
     draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}
    >
      <AnalogClock tz={tzRight} label={tzRight} face={clockFaceRight} />
    </div>
  </div>

  {/* GLASSMORPHISM TOOLTIP (Triggered by doubleclick) */}
  {activeClockSide && !isChangingTz && !isChangingFace && (
    <div 
      className="scale-150 absolute  top-16 lg:top-32 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white/10 backdrop-blur-xl border border-white/20 shadow-2xl rounded-2xl p-2 flex items-center gap-2 animate-in zoom-in-90 duration-200 min-w-[180px] justify-center select-none"
      style={{ zIndex: 100 }}
      draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}
    >
      <button 
        onClick={(e) => {
          e.stopPropagation();
          setIsChangingTz(true);
        }}
        className="px-4 py-2 bg-yellow-500 text-black rounded-xl text-xs font-bold shadow-lg active:scale-95 transition-all whitespace-nowrap"
      >
        Change Timezone
      </button>

      <button 
        onClick={(e) => {
          e.stopPropagation();
          setIsChangingFace(true);
        }}
        className="px-4 py-2 bg-yellow-500 text-black rounded-xl text-xs font-bold shadow-lg active:scale-95 transition-all whitespace-nowrap"
      >
        Change Face
      </button>
      
      <div className="h-6 w-[1px] bg-white/20 mx-1" />
      
      <button 
        onClick={() => setActiveClockSide(null)}
        className="p-2 text-white hover:bg-white/10 rounded-xl transition-colors"
      >
        ✕
      </button>
    </div>
  )}

  {/* TIMEZONE SELECTION SCREEN */}
  {isChangingTz && (
    <div className="absolute inset-0 z-[110] flex items-center justify-center p-6 bg-black/80 backdrop-blur-md"
    draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}>
      <div className="bg-white/10 backdrop-blur-2xl border border-white/20 p-5 rounded-3xl w-full max-w-[220px]   shadow-2xl">
        <h4 className="text-white text-[10px] font-bold mb-4 uppercase opacity-50 tracking-widest text-center">Select Timezone</h4>
        <div className="grid gap-2 max-h-[160px] overflow-y-auto pr-2 custom-tz-scrollbar">
          {TIMEZONES.map((zone) => (
            <button
              key={zone.value}
              onClick={() => {
                if (activeClockSide === 'left') setTzLeft(zone.value);
                else setTzRight(zone.value);
                setIsChangingTz(false);
                setActiveClockSide(null);
              }}
              className="text-left px-4 py-2 rounded-xl text-lg text-white hover:bg-yellow-500 hover:text-black transition-all font-medium border border-white/5"
            >
              {zone.label}
            </button>
          ))}
        </div>
        <button 
          onClick={() => setIsChangingTz(false)}
          className="w-full mt-4 py-2 text-[10px] text-gray-400 hover:text-white uppercase font-black"
        >
          Cancel
        </button>
      </div>
    </div>
  )}

  {/* CLOCK FACE SELECTION SCREEN */}
  {isChangingFace && (
    <div className="absolute inset-0 z-[110] flex items-center justify-center p-6 bg-black/80 backdrop-blur-md"
    draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}>
      <div className="bg-white/10 backdrop-blur-2xl border border-white/20 p-5 rounded-3xl w-full max-w-[320px] shadow-2xl">
        <h4 className="text-white text-[10px] font-bold mb-4 uppercase opacity-50 tracking-widest text-center">Select Clock Face</h4>
        <div className="grid gap-2 max-h-[260px] overflow-y-auto pr-2 custom-tz-scrollbar">
          {CLOCK_FACES.map((face) => {
            const current = activeClockSide === 'left' ? clockFaceLeft : clockFaceRight;
            return (
              <button
                key={face.value}
                onClick={() => {
                  if (activeClockSide === 'left') setClockFaceLeft(face.value);
                  else setClockFaceRight(face.value);
                  setIsChangingFace(false);
                  setActiveClockSide(null);
                }}
                className={`text-left px-4 py-2 rounded-xl text-white hover:bg-yellow-500 hover:text-black transition-all border ${
                  current === face.value ? 'border-yellow-500' : 'border-white/5'
                }`}
              >
                <span className="block text-lg font-medium">{face.label}</span>
                <span className="block text-xs opacity-70 mt-0.5 leading-snug">{face.desc}</span>
              </button>
            );
          })}
        </div>
        <button 
          onClick={() => setIsChangingFace(false)}
          className="w-full mt-4 py-2 text-[10px] text-gray-400 hover:text-white uppercase font-black"
        >
          Cancel
        </button>
      </div>
    </div>
  )}

  {/* EXPANDED 10-DAY FORECAST (flips in over the panel) */}
  {weatherExpanded && (
    <div
      className="absolute inset-0 z-[90] flex items-center justify-center pointer-events-none"
      draggable={false}
      onPointerDownCapture={(e) => e.stopPropagation()}
      onMouseDownCapture={(e) => e.stopPropagation()}
      onTouchStartCapture={(e) => e.stopPropagation()}
    >
      <div
        className={`pointer-events-auto touch-manipulation ${
          weatherFlipPhase === 'out' ? 'wx-flip-out' : ''
        } ${weatherFlipPhase === 'in' ? 'wx-flip-in' : ''}`}
        onDoubleClick={(e) => {
          // double-clicking a day row or the hourly strip shouldn't flip back
          if (e.target.closest('[data-wx-nodbl]')) return;
          handleWeatherFlip();
        }}
        onAnimationEnd={handleWeatherFlipEnd}
      >
        <WeatherForecastCard
          forecast={weatherForecast}
          width={weatherSize.w}
          height={weatherSize.h}
        />
      </div>
    </div>
  )}
</div>




    {user ? (
      <>



    <hr className="border-white/10 mx-16 my-4  col-span-2" />
 {/* ========================================================= */}
    {/* TWO NEW COLUMNS SIDE-BY-SIDE (Inbetween Clock & Timer)     */}
    {/* ========================================================= */}
    
    {/* NEW SUB-PANEL A (Left) */}
    {/* weather Weather */}
{/* Weather Widget Container */}
<div 
  className="bg-black/70 mx-4 lg:mx-24 rounded-3xl border border-white/10 shadow-xl flex flex-col lg:flex-row items-center lg:items-stretch justify-between text-center w-full overflow-hidden"
  draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}
>
  {/* Left Column: Map Container */}
  <div className="map-container relative w-full lg:w-1/2 aspect-[16/9] min-h-[300px] overflow-hidden rounded-l-3xl">
   <svg 
    viewBox="0 0 1500 750" /* <-- Increased dimensions to zoom out */
    className="map-background w-full h-full absolute inset-0 object-cover block"
    preserveAspectRatio="xMidYMid slice"
  >
    {/* Ocean & Lake Background (Match the new wider viewBox size) */}
    <rect fill="#90daee" width="1560" height="630" />
      
      {/* --- WRAPPER GROUP WITH X-OFFSET (Pushes map right) --- */}
<g transform="translate(230, 30)"> {/* Optional: adjust translation if you need to reposition it */}  
        {/* Detailed Contiguous US Landmass */}
        <path
          fill="#f5f0e5"
          stroke="#cbd5e1"
          strokeWidth="2"
          strokeLinejoin="round"
          d="M 120,70 
              L 180,68 L 260,65 L 340,63 L 440,62 L 530,62 L 600,60 
              L 640,60 L 675,65 L 705,75 L 730,78 L 770,72 L 785,55 L 810,45 
              L 845,65 L 870,50 L 910,95 L 875,130 L 890,160 L 860,185 
              L 845,215 L 840,255 L 820,305 L 830,365 
              L 855,445 L 850,510 L 825,515 L 815,485 L 800,450 
              L 785,420 L 760,405 L 735,410 L 705,425 L 685,425 L 680,445 
              L 660,445 L 655,470 L 635,475 L 620,440 L 595,440
              L 575,448 L 565,475 L 535,490 L 525,540 L 495,545 L 450,515 
              L 415,445 L 380,445 L 375,400 L 320,400 L 260,395 L 235,395 
              L 205,370 L 170,335 L 140,285 L 120,215 L 100,165 Z"
        />

        {/* --- Detailed Individual Great Lakes --- */}
        <path fill="#90daee" stroke="#cbd5e1" strokeWidth="1" d="M 605,82 C 615,70 645,68 670,75 C 685,82 675,95 655,95 C 635,95 625,100 610,92 Z" />
        <path fill="#90daee" stroke="#cbd5e1" strokeWidth="1" d="M 655,108 C 665,108 670,125 668,155 C 665,175 650,175 645,155 C 642,130 648,110 655,108 Z" />
        <path fill="#90daee" stroke="#cbd5e1" strokeWidth="1" d="M 678,95 C 695,90 710,110 705,135 C 698,145 688,140 682,125 C 678,115 670,105 678,95 Z" />
        <path fill="#90daee" stroke="#cbd5e1" strokeWidth="1" d="M 700,148 C 720,138 745,138 750,145 C 738,155 715,160 700,148 Z" />
        <path fill="#90daee" stroke="#cbd5e1" strokeWidth="1" d="M 758,135 C 775,130 790,135 792,142 C 780,148 765,148 758,135 Z" />
      </g>
    </svg>

    <div className="map-cities absolute inset-0 w-full h-full pointer-events-none">
      {/* City Markers - If you want these to shift with the map, wrap them in a styled div or add pixel offset */}
      <div style={{ '--x': '16', '--y': '16', pointerEvents: 'auto' }} className="map-city group cursor-pointer absolute transition-transform duration-300 hover:scale-200">
        <div className="map-city__label"><span data-icon="📍" className="map-city__sign transition-transform duration-300 inline-block">Seattle</span></div>
      </div>
      <div style={{ '--x': '13', '--y': '54', pointerEvents: 'auto' }} className="map-city group cursor-pointer absolute transition-transform duration-300 hover:scale-200">
        <div className="map-city__label"><span data-icon="📍" className="map-city__sign transition-transform duration-300 inline-block">Los Angeles</span></div>
      </div>
      <div style={{ '--x': '63', '--y': '31', pointerEvents: 'auto' }} className="map-city group cursor-pointer absolute transition-transform duration-300 hover:scale-200">
        <div className="map-city__label"><span data-icon="📍" className="map-city__sign anim anim-grow transition-transform duration-300 inline-block">Chicago</span></div>
      </div>
      <div style={{ '--x': '50', '--y': '79', pointerEvents: 'auto' }} className="map-city group cursor-pointer absolute transition-transform duration-300 hover:scale-200">
        <div className="map-city__label"><span data-icon="📍" className="map-city__sign transition-transform duration-300 inline-block">Houston</span></div>
      </div>
      <div style={{ '--x': '84', '--y': '26', pointerEvents: 'auto' }} className="map-city group cursor-pointer absolute transition-transform duration-300 hover:scale-200">
        <div className="map-city__label"><span data-icon="📍" className="map-city__sign anim anim-slidein transition-transform duration-300 inline-block">New York</span></div>
      </div>
      <div style={{ '--x': '83', '--y': '83', pointerEvents: 'auto' }} className="map-city group cursor-pointer absolute transition-transform duration-300 hover:scale-200">
        <div className="map-city__label"><span data-icon="📍" className="map-city__sign anim anim-slidein transition-transform duration-300 inline-block">Miami</span></div>
      </div>
    </div>
  </div>

  {/* Right Column: Headings / Content Section */}
  <div className="weather-info w-full lg:w-1/2 p-6 flex flex-col justify-center items-start text-left">
    {/* <h2 className="text-2xl font-bold text-white mb-2">Weather Conditions</h2>
    <h3 className="text-lg text-gray-300 mb-1">Select a city on the map</h3>
    <p className="text-sm text-gray-400">Detailed forecast and regional metrics will appear here.</p> */}
    <h1> WEATHER IS NOT WORKING</h1>
  </div>
</div>
    {/* NEW SUB-PANEL B (Right) */}
  
    <hr className="border-white/10 mx-16 my-4 col-span-2" />


   




       
         {/* PANEL 3: QUICK LINKS (Cloud, Email, etc.) */}
        <div className="relative bg-black/70 p-0 rounded-3xl border border-white/10 shadow-xl flex flex-col min-h-[520px] lg:min-h-[620px]">
          {/* <h3 className="text-white font-bold mb-3 text-2xl text-center">External Links - HOLD Button to change the Link</h3>
          <div className="grid grid-cols-2 gap-4 flex-grow">
            {[
              { name: "Cloud", icon: "☁️", url: "https://drive.google.com" },
              { name: "Email", icon: "📧", url: "https://gmail.com" },
              { name: "Video Streaming", icon: "📺", url: "https://youtube.com" },
              { name: "Google Gemeni", icon: "AI", url: "https://gemini.google.com/" }
            ].map((site) => (
              <a 
                key={site.name}
                href={site.url} 
                target="_blank" 
                rel="noreferrer"
                className="flex flex-col items-center justify-center p-4 bg-white/5 hover:bg-yellow-500/20 rounded-2xl transition-all border border-white/5 group"
              >
                <span className="text-7xl mb-2 group-hover:scale-110 transition-transform">{site.icon}</span>
                <span className="text-gray-300 text-xl font-medium">{site.name}</span>
              </a>
            ))}
          </div> */}
          <div className="relative bg-black/70 px-8 pt-2 rounded-3xl border border-white/10 shadow-xl flex flex-col min-h-[320px] lg:min-h-[320px]"
          draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}
          >
          <h3 className="text-white font-bold m-1 p-4 text-2xl text-center">Your Apps</h3>

          <div className="grid grid-cols-2 gap-4 flex-grow">
            {[
              { name: "Music", icon: "🎼", 
                targetId: "contactWindow" },
              { name: "Notes", icon: "🧾", targetId: "notes" },
            ].map((site) => (
                  <button 
              key={site.name}
              onClick={(e) => {
                e.stopPropagation();
                // This calls your existing logic to add the ID to the active overlay state
                setActiveOverlay(prev => {
                  if (isMobileOrTablet) return [site.targetId]; 
                  if (prev.includes(site.targetId)) {
                    return [...prev.filter(item => item !== site.targetId), site.targetId];
                  }
                  return [...prev, site.targetId];
                });
              }}
              className="flex flex-col items-center justify-center p-4 bg-white/5 hover:bg-yellow-500/20 rounded-2xl transition-all border border-white/5 group"
            >
                <span className="text-8xl mb-2 group-hover:scale-110 transition-transform">{site.icon}</span>
                <span className="text-gray-300 text-2xl font-medium">{site.name}</span>
              </button>
            ))}
          </div>
          <h3 className="text-white font-bold p-6 mb-3 text-2xl text-center">External Links - Youtube & Google Gemeni</h3>
          <div className="grid grid-cols-2 gap-4 flex-grow">
            {[
            
              { name: "Video Streaming", icon: "🎬", url: "https://youtube.com" },
              { name: "Google AI", icon: "/textures/AI1.png", url: "https://gemini.google.com/" }
            ].map((site) => (
              <a 
                key={site.name}
                href={site.url} 
                target="_blank" 
                rel="noreferrer"
                className="flex flex-col items-center justify-center p-4 bg-white/5 hover:bg-yellow-500/20 rounded-2xl transition-all border border-white/5 group"
              >
                {/* <span className="text-7xl mb-2 group-hover:scale-110 transition-transform">{site.icon}</span> */}
                {/* --- ICON RENDERER --- */}
                <div className="text-7xl mb-2 group-hover:scale-110 transition-transform h-20 w-20 flex items-center justify-center">
                  {site.icon.includes("/") ? (
                    /* If it contains a slash, it's a PNG/SVG path */
                    <img 
                      src={site.icon} 
                      alt={site.name} 
                      className="w-full h-full object-contain" 
                    />
                  ) : (
                    /* Otherwise, it's just an Emoji/Text */
                    <span>{site.icon}</span>
                  )}
                </div>
                <span className="text-gray-300 text-xl font-medium">{site.name}</span>
              </a>
            ))}
          </div> 
        </div>
        </div>
        
            <hr className="border-white/10 mx-16 my-4  col-span-2" />
    {/* ========================================================= */}
    {/* NEW FULL-WIDTH PANEL (Inbetween Clock & Focus Timer)      */}
    {/* ========================================================= */}
    <div 
      className="bg-black/70 p-8 lg:p-12 mx-2 lg:mx-24 rounded-3xl border border-white/10 shadow-xl flex flex-col items-center justify-center text-center min-h-[350px] col-span-2"
      draggable={false}
      onPointerDownCapture={(e) => e.stopPropagation()}
      onMouseDownCapture={(e) => e.stopPropagation()}
      onTouchStartCapture={(e) => e.stopPropagation()}
    >
      <h3 className="text-white font-bold mb-2 uppercase tracking-widest text-xs opacity-50">Custom Full-Width Panel</h3>
      <p className="text-gray-300 text-lg">
        Add your new widgets, notes, or controls here! This panel spans the full window width using <code className="text-yellow-500 font-mono">col-span-2</code>.
      </p>
    </div>

    <hr className="border-white/10 mx-16 my-4  col-span-2" />

    <div 
      className="bg-black/70 p-8 lg:p-12 mx-2 lg:mx-24 rounded-3xl border border-white/10 shadow-xl flex flex-col items-center justify-center text-center min-h-[350px] col-span-2"
      draggable={false}
      onPointerDownCapture={(e) => e.stopPropagation()}
      onMouseDownCapture={(e) => e.stopPropagation()}
      onTouchStartCapture={(e) => e.stopPropagation()}
    >
      <h3 className="text-white font-bold mb-2 opacity-50 text-xs uppercase tracking-widest">Focus Timer</h3>
      <div className="flex items-center justify-center gap-6 mb-4"
      draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}>
        <button onClick={() => setTimerSeconds(prev => Math.max(0, prev - 60))} className="text-gray-500 hover:text-yellow-500 text-5xl font-bold">–</button>
        <div className="text-9xl lg:text-[200px] font-mono text-yellow-500 min-w-[140px] drop-shadow-[0_0_10px_rgba(234,179,8,0.3)]">
          {formatTimerDisplay(timerSeconds)}
        </div>
        <button onClick={() => setTimerSeconds(prev => prev + 60)} className="text-gray-500 hover:text-yellow-500 text-5xl font-bold">+</button>
      </div>
      <div className="flex gap-3"
      draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}>
        <button 
          onClick={() => setTimerIsRunning(!timerIsRunning)} 
          className={`px-6 py-2 rounded-xl font-bold transition-all ${timerIsRunning ? 'bg-orange-500/20 text-orange-500 border border-orange-500/50' : 'bg-green-600 text-white'}`}
        >
          {timerIsRunning ? 'Pause' : 'Start'}
        </button>
        <button onClick={() => { setTimerIsRunning(false); setTimerSeconds(300); }} className="px-6 py-2 bg-white/5 text-gray-300 rounded-xl border border-white/10">Reset</button>
      </div>
    </div>

    <hr className="border-white/10 mx-16 my-4  col-span-2" />

         {/* PANEL 4: PROFILE & SIGN OUT (Original UI) */}
        <div className="relative bg-black/80 p-6 rounded-3xl border border-white/20 shadow-xl flex flex-col items-center justify-center text-center  min-h-[320px] lg:min-h-[320px]"
        >
          <div className="w-16 h-16 bg-gradient-to-tr from-yellow-400 to-orange-500 rounded-full flex items-center justify-center text-2xl mb-4">
            {user.email?.charAt(0).toUpperCase() || "U"}
          </div>
          <h2 className="text-xl font-bold text-white leading-tight">Account</h2>
          <p className="text-gray-400 text-sm mb-6 truncate w-full">{user.email}</p>
          <button 
            onClick={() => useStore.getState().logout()}
            className="w-full py-3 bg-red-500/80 hover:bg-red-600 text-white rounded-xl font-bold transition-all text-sm"
            draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}
          >
            Logout from SirMurOS
          </button>
        </div>
         {/* PANEL 5: QUICK LINKS (Cloud, Email, etc.) */}
         
       
      </>
    ) : (
      /* LOGIN / SIGNUP / RESET FORMS (Shows when logged out) */
      <div className="lg:col-span-2 flex justify-center items-center py-10 lg:py-12  scale-100">
        <div className="max-w-2xl lg:max-w-lg w-full text-5xl lg:text-2xl" 
        draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}>
          {view === "login" && (
            <form onSubmit={onLoginSubmit} className="space-y-4 bg-black/70 p-8 rounded-3xl border border-white/20 shadow-xl relative">
               <h2 className="text-3xl font-bold text-white text-center mb-4">Member Login</h2>
               <input 
                 type="email" 
                 placeholder="Email Address"
                 value={email}
                 onChange={(e) => setEmail(e.target.value)}
                 className="w-full p-4 rounded-xl bg-gray-100 outline-none focus:ring-2 focus:ring-yellow-500 text-gray-800"
                 required
               />
               <div className="relative">
                 <input 
                   type={showPassword ? "text" : "password"}
                   placeholder="Password"
                   value={password}
                   onChange={(e) => setPassword(e.target.value)}
                   className="w-full p-4 rounded-xl bg-gray-100 outline-none focus:ring-2 focus:ring-yellow-500 text-gray-800"
                   required
                 />
                 <button 
                   type="button"
                   onClick={() => setShowPassword(!showPassword)}
                   className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700 text-sm font-bold"
                 >
                   {showPassword ? "HIDE" : "SHOW"}
                 </button>
               </div>
               <button type="submit" className="w-full py-4 bg-yellow-600 hover:bg-green-700 text-white rounded-xl font-bold transition-colors">
                 Sign In
               </button>
               <div className="flex flex-col items-center gap-3 mt-4">
                 <button type="button" onClick={() => setView("signup")} className="text-white underline text-lg">Create Account</button>
                 <button type="button" onClick={() => setView("reset")} className="text-gray-400 text-sm">Forgot Password?</button>
               </div>
               
            </form>
          )}

          
                                  {view === "signup" && (
                                    <form 
                                      onSubmit={onSignupSubmit}
                                      className="w-full grid grid-cols-2 gap-4 mb-4 bg-black/80 p-8 rounded-3xl backdrop-blur-md border border-white/20 shadow-xl"
                                    >
                                      <h2 className="col-span-2 text-2xl font-bold text-white text-center mb-2">Create Account</h2>
                                      <input 
                                        type="text" 
                                        placeholder="Full Name"
                                        className="col-span-1 p-4 rounded-xl bg-gray-100 border-none outline-none focus:ring-2 focus:ring-yellow-500 text-gray-800"
                                        required
                                      />
                                      <input 
                                        type="tel" 
                                        placeholder="Phone (Optional)"
                                        className="col-span-1 p-4 rounded-xl bg-gray-100 border-none outline-none focus:ring-2 focus:ring-yellow-500 text-gray-800"
                                      />
                                      <input 
                                        type="email" 
                                        placeholder="Email Address"
                                        value={email}                    // ← Add this
                                        onChange={(e) => setEmail(e.target.value)}  // ← Add this
                                        className="col-span-2 p-4 rounded-xl bg-gray-100 border-none outline-none focus:ring-2 focus:ring-yellow-500 text-gray-800"
                                        required
                                      />
                                      <div className="col-span-2 space-y-2">
                                        
                                      <input 
                                        type={showPassword ? "text" : "password"}
                                        placeholder="Create Password"
                                        value={signupPassword}
                                        onChange={(e) => setSignupPassword(e.target.value)}
                                        className="w-full p-4 rounded-xl bg-gray-100 border-none outline-none focus:ring-2 focus:ring-yellow-500 text-gray-800 large-dots"
                                        required
                                      />
                                      <button 
                                      type="button"
                                      onClick={() => setShowPassword(!showPassword)}
                                      className="absolute right-12 top-[248px] -translate-y-1/2 text-gray-500 hover:text-gray-700 text-sm font-bold"
                                    >
                                      {showPassword ? "HIDE" : "SHOW"}
                                    </button>
                                      
                                      {/* PASSWORD STRENGTH METER */}
                                      <div className="flex gap-1 h-1.5 w-full mt-1">
                                        <div className={`h-full flex-1 rounded-full transition-all duration-500 ${strength >= 1 ? 'bg-red-500' : 'bg-gray-600'}`}></div>
                                        <div className={`h-full flex-1 rounded-full transition-all duration-500 ${strength >= 2 ? 'bg-orange-500' : 'bg-gray-600'}`}></div>
                                        <div className={`h-full flex-1 rounded-full transition-all duration-500 ${strength >= 3 ? 'bg-green-500' : 'bg-gray-600'}`}></div>
                                      </div>
                                      
                                      {/* REQUIREMENTS LIST */}
                                      <div className="text-[10px] text-gray-300 flex justify-between px-1">
                                        <span className={signupPassword.length >= 8 ? "text-green-400" : ""}>8+ Chars</span>
                                        <span className={/[A-Z]/.test(signupPassword) ? "text-green-400" : ""}>1 Uppercase</span>
                                        <span className={/[0-9!@#$%^&*]/.test(signupPassword) ? "text-green-400" : ""}>1 Num/Spec</span>
                                      </div>
                                    </div>

                                    <div className="col-span-2 flex items-center gap-2 py-2">
                                    <input type="checkbox" id="terms" className="w-5 h-5 accent-yellow-500" required />
                                    <label htmlFor="terms" className="text-gray-200 text-sm">
                                      Accept{" "}
                                      <span 
                                        onClick={() => setShowTermsModal(true)}
                                        className="text-yellow-400 underline cursor-pointer hover:text-yellow-300 transition-colors"
                                      >
                                        Terms & Conditions
                                      </span>
                                    </label>
                                  </div>

                                    <button 
                                      type="submit"
                                      disabled={strength < 3}
                                      className="col-span-2 py-4 bg-green-600 hover:bg-green-700 disabled:bg-gray-500 disabled:opacity-50 text-white rounded-xl font-bold transition-all"
                                    >
                                      {strength < 3 ? "Fix Password to Continue" : "Register Now"}
                                    </button>
                                    
                                    <button type="button" onClick={() => setView("login")} className="col-span-2 text-sm text-gray-300 underline">
                                      Already have an account? Login
                                    </button>
                                  </form>
                                )}
          
           {view === "reset" && (
                                    /* RESET PASSWORD FORM */
                                    <form 
                                     onSubmit={onResetSubmit}
                                      className="w-full space-y-4 mb-4 bg-black/90 p-8 rounded-3xl backdrop-blur-md border border-white/20 shadow-xl"
                                    >
                                      <h2 className="text-2xl font-bold text-white text-center mb-4">Reset Password</h2>
                                      <input 
                                        type="email" 
                                        placeholder="Email Address"
                                        className="w-full p-4 rounded-xl bg-gray-100 border-none outline-none focus:ring-2 focus:ring-yellow-500 text-gray-800"
                                        required
                                      />
                                      <button className="w-full py-4 bg-yellow-600 text-white rounded-xl font-bold">Send Link</button>
                                      <button type="button" onClick={() => setView("login")} className="w-full text-sm text-gray-300">Back</button>
                                    </form>
                                  )}

                                  {/* Bottom SPACE (UNDERNEATH THE LOGIN VIEW) */}
                                  {view === "login" && (
                                    <div className="flex flex-col items-center gap-3 mb-24">
                                   </div>
                                  )}
                        
                              
        </div>
      </div>
    )}

    {/* Terms Modal (Independent of grid) */}
      {showTermsModal && (
  /* The Overlay Layer */
  <div className=" inset-0  flex items-center justify-center  backdrop-blur-md">
    
    <div 
      className="relative  w-[450px] h-[760px] bg-[#1a1a1a] border border-gray-700 rounded-3xl shadow-2xl flex flex-col overflow-hidden"
      onClick={(e) => e.stopPropagation()} // Prevents clicking the modal from closing it
    >
      
      {/* Header */}
      <div className="w-full p-6 border-b border-gray-800 flex justify-between items-center bg-[#222]">
        <h3 className="text-xl font-bold text-white">Terms of Service</h3>
        <button 
          onClick={() => setShowTermsModal(false)}
          className="text-gray-400 hover:text-white text-2xl leading-none"
        >
          ✕
        </button>
      </div>

      {/* Scrollable Body - Added w-full */}
      <div className="w-full flex-grow p-6 overflow-y-auto text-gray-300 text-sm leading-relaxed">
        
        <p className="mb-4 text-center">
          <strong>User Responsibility & Conduct</strong> You are solely responsible for the content you upload. By using this app, you agree:
          <br />Not to engage in any illegal or criminal activity.
          <br />To comply with all applicable laws of the United States of America.
          <br />That you own or have the necessary rights to the media you are using.

        </p>
        <p className="mb-4 text-center">
          <strong>Limitation of Liability</strong> Since we do not have control over user-uploaded content, we are not liable for any copyright infringement, damages, or legal repercussions resulting from your use of the application. The tool is provided "as-is" for research and productivity purposes.
        </p>
        <p className="mb-4 text-center">
          <strong>DMCA Notice</strong> We comply with the Digital Millennium Copyright Act. 
        </p>
      </div>

      {/* Footer */}
      
    </div>
  </div>
)}
  </div>
)
 
                 : id === "contactWindow" ? (
                  // NEW SPECIAL OVERLAY FOR NEWmusicWINDOW
<div className="flex flex-col lg:grid lg:grid-cols-12 gap-6 p-6 lg:h-[120vh] h-auto overflow-y-auto lg:overflow-hidden text-white text-4xl animate-rainbow-flow bg-gradient-to-r from-pink-500/20 via-indigo-500/20 to-emerald-500/20 bg-[length:400%_400%]">  
  {/* SIDEBAR: LIBRARY & PLAYLIST NAV (Col 1-3) */}
  <div className="col-span-12 lg:col-span-3 flex flex-col gap-4 border-r border-gray-800 pr-4  min-h-[220px] overflow-y-visible lg:overflow-hidden">
    <div className="flex items-center justify-between px-2"
  
  >
      <h3 className="text-xs font-bold uppercase text-gray-500 tracking-widest">Library</h3>
      <span className="text-[10px] text-gray-600">{Object.keys(useStore.getState().playlists).length} / 10</span>
    </div>

    <div className="flex flex-col gap-2 overflow-y-auto custom-scrollbar flex-1"
    
    draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}
  >
      {Object.keys(useStore.getState().playlists).map((name) => {
        const isBrowsing = useStore.getState().activePlaylist === name;
        const isCurrentlyPlayingList = useStore.getState().playingPlaylist === name;
        
        return (
          <button
            key={name}
            onClick={() => useStore.getState().setActivePlaylist(name)}
            className={`text-left px-4 py-3 rounded-xl transition-all group ${
              isBrowsing 
              ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/20' 
              : 'text-gray-400 hover:bg-neutral-800 hover:text-gray-200'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="truncate font-medium">{name}</span>
              {isCurrentlyPlayingList && isPlaying && (
                <div className="flex gap-0.5 items-end h-3">
                  <div className="w-0.5 bg-current animate-bounce" style={{animationDuration: '0.4s'}}></div>
                  <div className="w-0.5 bg-current animate-bounce" style={{animationDuration: '0.7s'}}></div>
                </div>
              )}
            </div>
          </button>
        );
      })}

      {/* ADD PLAYLIST BUTTON (Max 10 total) */}
      {Object.keys(useStore.getState().playlists).length < 10 && (
        <button 
          onClick={() => {
            const name = prompt("Enter new playlist name:");
            if (name) useStore.getState().addPlaylist(name);
          }}
          className="mt-2 border border-dashed border-gray-700 hover:border-blue-500 hover:text-blue-500 p-3 rounded-xl text-sm text-gray-500 transition-colors flex items-center justify-center gap-2"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"/></svg>
          New Playlist
        </button>
      )}
    </div>
  </div>

  {/* MAIN CONTENT AREA (Col 4-12) */}
  <div className=" lg:col-span-9 grid lg:grid-cols-2 gap-8 h-[160vh] lg:h-[90vh] overflow-hidden">
    
    
    
<div className="bg-neutral-900 pt-24  p-8 rounded-3xl border border-gray-700 flex flex-col items-center justify-center gap-8 shadow-inner relative overflow-hidden h-full">
  
  {/* 1. RESTORED: TOP BADGE */}
  <div className="absolute top-4 left-4 flex items-center gap-2 text-[30px] text-gray-500 font-mono uppercase tracking-widest">
    <span className={`w-2 h-2 rounded-full ${isPlaying ? 'bg-blue-500 animate-pulse' : 'bg-gray-600'}`}></span>
    Playing from: {playingPlaylist}
  </div>

  {/* 2. RESTORED: DYNAMIC VINYL / MUSIC ICON */}

    <div           onClick={togglePlay}
 className={` mt-2 bottom-0 3 w-44 h-44 lg:w-72 lg:h-72 rounded-full bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center shadow-xl transition-transform duration-500 ${isPlaying ? 'animate-spin-slow scale-105' : 'scale-100'}`}>
      <svg className="w-24 h-24 text-white" fill="currentColor" viewBox="0 0 24 24">
        <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
      </svg>
    </div>

  
  <div className="w-full flex flex-col gap-6"
   draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}
>
    
    {/* 3. POSITION BAR */}
    <div className="w-full flex flex-col gap-2">
      <input
        type="range"
        min="0"
        max={duration || 0}
        value={currentTime}
        onInput={(e) => window.__AUDIO_ENGINE__?.seek(Number(e.target.value))}
        className="w-full h-1.5 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-blue-500"
      />
      <div className="flex justify-between text-[30px] text-gray-500 font-mono">
        <span>{formatTime(currentTime)}</span>
        <span>{formatTime(duration)}</span>
      </div>
    </div>

    {/* 4. EXPANSIVE CONTROLS ROW */}
    <div className="flex items-center w-full gap-4">
      
      {/* LEFT: Shuffle & Repeat (Fills space to the left) */}
      <div className="flex-1 flex items-center justify-start gap-6">
        <button 
          onClick={toggleShuffle}
          className={`transition-all hover:scale-110 ${isShuffled ? 'text-blue-500' : 'text-gray-600 hover:text-gray-400'}`}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
          </svg>
        </button>
        <button 
          onClick={toggleRepeat}
          className={`relative transition-all hover:scale-110 ${repeatMode !== 'off' ? 'text-blue-500' : 'text-gray-600 hover:text-gray-400'}`}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          {repeatMode === 'one' && <span className="absolute -top-1.5 -right-1.5 text-[8px] font-bold bg-blue-500 text-white rounded-full w-3 h-3 flex items-center justify-center">1</span>}
        </button>
      </div>

      {/* CENTER: Fixed Playback Controls */}
      <div className="flex items-center gap-6 shrink-0">
        <button 
          onClick={() => {
            const time = window.__AUDIO_ENGINE__?.getCurrentTime() || 0;
            if (time > 3) window.__AUDIO_ENGINE__.restart();
            else useStore.getState().prevTrack();
          }}
          className="text-gray-400 hover:text-white transition-colors"
        >
          <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg>
        </button>

        <button
          onClick={togglePlay}
          className={`w-16 h-16 rounded-full flex items-center justify-center transition-all shadow-lg active:scale-90 ${isPlaying ? 'bg-red-500 hover:bg-red-600' : 'bg-white hover:bg-gray-200'}`}
        >
          {isPlaying ? (
            <svg className="w-8 h-8 text-white" fill="currentColor" viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
          ) : (
            <svg className="w-8 h-8 text-black" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
          )}
        </button>

        <button 
          onClick={() => useStore.getState().nextTrack()}
          className="text-gray-400 hover:text-white transition-colors"
        >
          <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>
        </button>
      </div>

      {/* RIGHT: Volume (Expansive with Mute Toggle) */}
              <div className="flex-1 flex items-center justify-end gap-3 group">
                <button 
                  onClick={toggleMute}
                  className="text-gray-600 hover:text-blue-500 transition-colors p-1"
                  title={volume === 0 ? "Unmute" : "Mute"}
                >
                  {/* Dynamic Volume Icon */}
                  {volume === 0 ? (
                    <svg className="w-5 h-5 text-red-500" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/>
                    </svg>
                  ) : volume < 0.5 ? (
                    <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M7 9v6h4l5 5V4L7 9zm11.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/>
                    </svg>
                  ) : (
                    <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>
                    </svg>
                  )}
                </button>

                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={volume || 0}
                  onChange={(e) => setVolume(parseFloat(e.target.value))}
                  className="w-full max-w-[120px] h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                />
              </div>

    </div>
  </div>
</div>





    {/* RIGHT SIDE: DYNAMIC PLAYLIST VIEW (UP NEXT / BROWSE) */}
    <div className="bg-neutral-900 p-6 rounded-3xl border border-gray-800 flex flex-col shadow-lg  overflow-hidden">
                <div className="flex items-center gap-2">
                      
                      <input 
                        type="file" 
                        ref={fileInputRef} 
                        onChange={handleFileUpload} 
                        accept=".mp3" 
                        className="hidden" 
                      />
                      
                      <button 
                        disabled={isUploading || isProcessing}
                        onClick={() => fileInputRef.current.click()}
                        className={`px-4 py-2 rounded-lg transition-all flex items-center gap-2 text-2xl text-white ${
                          isProcessing ? "bg-amber-600 animate-pulse" : "bg-blue-600 hover:bg-blue-500"
                        }`}
                      >
                        {isUploading && "Uploading to Cloud..."}
                        {isProcessing && (
                          <>
                            <svg className="animate-spin h-3 w-3 text-white" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none"></circle>
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
                            </svg>
                            Optimizing Bitrate (128kbps)...
                          </>
                        )}
                        {!isUploading && !isProcessing && "+ Upload MP3"}
                      </button>
                      <p className="text-[10px] text-gray-500 italic">
                        Files &gt; 128kbps are automatically compressed to save storage.
                      </p>
                </div>
                
      <div className="flex-1 overflow-y-auto pr-2 space-y-2 custom-scrollbar"
      
       draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}
>
        {useStore.getState().playlists[useStore.getState().activePlaylist]?.length === 0 && (
          <div className="flex flex-col items-center justify-center h-40 text-gray-600 border-2 border-dashed border-gray-800 rounded-2xl">
            <p className="text-4xl">Playlist is empty</p>
          </div>
        )}

        {useStore.getState().playlists[useStore.getState().activePlaylist]?.map((track, index) => {
          const isActuallyPlaying = (useStore.getState().playingPlaylist === useStore.getState().activePlaylist && useStore.getState().currentTrackIndex === index);
          
          return (
            <div 
              key={index}
              onClick={() => useStore.getState().selectTrack(useStore.getState().activePlaylist, index)}
              className={`p-4 rounded-xl cursor-pointer transition-all border group flex items-center justify-between ${
                isActuallyPlaying 
                  ? 'bg-blue-600/20 border-blue-500 shadow-lg' 
                  : 'bg-neutral-800/40 border-transparent hover:bg-neutral-800 hover:border-gray-700'
              }`}
            >
              <div className="flex items-center gap-4">
                <span className={`text-xs font-mono w-4 ${isActuallyPlaying ? 'text-blue-400' : 'text-gray-500 group-hover:text-gray-300'}`}>
                  {String(index + 1).padStart(2, '0')}
                </span>
                <div>
                  <h3 className={`font-bold text-3xl ${isActuallyPlaying ? 'text-white' : 'text-gray-300'}`}>
                    {track.title}
                  </h3>
                  <p className="text-[20px] text-gray-500 uppercase tracking-tighter">{track.artist}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 ml-auto">
                  <button 
                    onClick={(e) => {
                      e.stopPropagation(); // Stop the song from playing when clicking delete
                      if(window.confirm(`Are you sure you want to delete "${track.title}"?`)) {
                        useStore.getState().deleteTrack(useStore.getState().activePlaylist, track);
                      }
                    }}
                    className="opacity-0 group-hover:opacity-100 p-2 text-gray-500 hover:text-red-500 transition-all hover:bg-red-500/10 rounded-lg"
                    title="Delete track"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
        </div>
              {isActuallyPlaying && (
                <div className="w-2 h-2 bg-blue-500 rounded-full animate-ping"></div>
              )}
            </div>
          );
        })}
      </div>
    </div>

  </div>
</div>
        ) : id === "notes" ? (  // CHANGE THE FALLBACK TO AN EXPLICIT ID CHECK                 
              <div className="text-center"
               
              >
                <div className="flex flex-col lg:grid lg:grid-cols-2 gap-8 p-6 h-full overflow-y-auto">
                  {/* ==================== TOOLBAR ==================== */}
                        <div className="col-span-2 flex flex-wrap justify-between items-center gap-4  border-b pb-2">
                          
                          {/* Last Updated */}
                          {lastUpdated && (
                            <div className="text-sm text-white">
                              Last saved: <span className="font-medium">{new Date(lastUpdated).toLocaleString()}</span>
                            </div>
                          )}

                          {/* Backup & Restore Buttons */}
                          <div className="flex gap-3">
                            <button 
                              onClick={() => useStore.getState().exportBackup()}
                              className="px-5 py-2.5 bg-gray-800 hover:bg-gray-700 text-white rounded-2xl text-sm flex items-center gap-2 transition-all active:scale-95"
                            >
                              💾 Backup All Notes
                            </button>

                            <label className="px-5 py-2.5 bg-gray-800 hover:bg-gray-700 text-white rounded-2xl text-sm flex items-center gap-2 transition-all active:scale-95 cursor-pointer">
                              📤 Restore Backup
                              <input 
                                type="file" 
                                accept=".json" 
                                onChange={(e) => {
                                  if (e.target.files[0]) {
                                    useStore.getState().importBackup(file);
                                    e.target.value = ''; // Reset input
                                  }
                                }}
                                className="hidden" 
                              />
                            </label>
                          </div>
                          </div>

{boardList.map((board, index) => {
        const boardId = board.id || board;
        const currentNotes = notesMap[boardId] || [];
        const currentInputValue = inputs[boardId] || "";

// NEW: Determine which pastel theme to use for this specific board
    // It tries board.colorIndex first, then falls back to the map index
    const themeIndex = (board.colorIndex !== undefined) ? board.colorIndex : (index % 5);
    const currentTheme = BOARD_THEMES[themeIndex];


        return (
          <div key={boardId} className="bg-slate-300 p-6 rounded-3xl border border-black flex flex-col shadow-lg h-full"
             
          >
            <div className="flex justify-between items-start mb-3 border-b pb-2">
              <div className="relative group flex-2">
                 
                <span className="text-[14px] uppercase text-gray-500 font-bold tracking-widest block mb-1">
                  {displayName}'s Workspace
                </span>
                
                <div className="flex items-center gap-2"
                draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}

                >
                  
                  <h2 
                    id={`title-${boardId}`}
                    contentEditable
                    spellCheck="false" 
                    suppressContentEditableWarning
                    className={` text-4xl font-bold text-black outline-none rounded px-1 transition-all ${newlyCreatedId === boardId ? 'bg-blue-50 ring-2 ring-blue-400' : 'hover:bg-gray-100'}`}
                    onFocus={(e) => {
                      const range = document.createRange();
                      range.selectNodeContents(e.target);
                      window.getSelection().removeAllRanges();
                      window.getSelection().addRange(range);
                    }}
                    onBlur={(e) => {
                      const newName = e.target.innerText.trim();
                      if (newName) renameBoard(boardId, newName);
                      setNewlyCreatedId(null); 
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.target.blur();
                      }
                    }}
                  >
                    {board.name || `Board ${index + 1}`}
                  </h2>

                  {/* Tooltip logic remains the same, but references the single state above */}
                  {newlyCreatedId === boardId && (
                    <div className="flex items-center gap-2 bg-blue-600 text-white px-2 py-1 rounded-lg shadow-lg animate-bounce duration-700">
                      <span className="text-[10px] font-bold whitespace-nowrap">Rename & Enter?</span>
                      <button 
                        onMouseDown={(e) => e.preventDefault()} 
                        onClick={() => setNewlyCreatedId(null)}
                        className="bg-white text-blue-600 rounded-full w-4 h-4 flex items-center justify-center text-xs font-bold"
                      >
                        ✓
                      </button>
                    </div>
                  )}
                </div>
                
                {!newlyCreatedId && (
                  <p className="absolute -bottom-6 left-1 text-[15px] !text-black opacity-0 group-hover:opacity-90 transition-opacity">
                    Click to rename
                  </p>
                )}

              
              </div>
              
              <div className="flex gap-2 "
              draggable={false}
              onPointerDownCapture={(e) => e.stopPropagation()}
              onMouseDownCapture={(e) => e.stopPropagation()}
              onTouchStartCapture={(e) => e.stopPropagation()}

              >
                <input type="file" id={`file-${boardId}`} className="hidden" accept=".txt" onChange={(e) => handleFileNotesUpload(e, boardId)} />
                <button onClick={() => document.getElementById(`file-${boardId}`).click()} className="text-[16px] bg-gray-100 p-2 rounded-lg hover:bg-blue-50 transition-colors">IMPORT TXT</button>
                <button onClick={() => window.confirm("Delete Board?") && removeBoard(boardId)} className="text-[16px] bg-gray-100 p-2 rounded-lg hover:bg-red-50 text-red-500 transition-colors">DELETE</button>
              </div>
            </div>

            
             

                          <div className="flex-grow overflow-y-auto min-h-[250px] max-h-[350px] mb-4 space-y-3 pr-2 select-text custom-scrollbar "
                          draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}

                          >
                            {currentNotes.map((note, noteIdx) => (
                              <NoteItem 


                                key={`${boardId}-${noteIdx}`} // Changed key slightly to avoid re-rendering issues
                                note={note} 
                                noteIdx={noteIdx}
                                 boardId={boardId}
                                theme={currentTheme} // PASS THE THEME HERE
                                onRemove={() => removeNote(boardId, noteIdx)} 
                              />
                            ))}
                          </div>




            <div className="flex flex-col gap-2"
            draggable={false}
  onPointerDownCapture={(e) => e.stopPropagation()}
  onMouseDownCapture={(e) => e.stopPropagation()}
  onTouchStartCapture={(e) => e.stopPropagation()}

            >
              
              <textarea 
          ref={el => inputRef.current[boardId] = el}
          value={currentInputValue} 
          rows={currentInputValue.includes('\n') ? 3 : 1} // Auto-expands slightly if multi-line
          onChange={(e) => {
            handleInputChange(boardId, e.target.value);
            // Auto-scroll to bottom of textarea
            const target = e.target;
            setTimeout(() => {
              target.scrollTop = target.scrollHeight;
            }, 0);
          }}
          onKeyDown={(e) => {
            // If user presses Enter without Shift -> Save Note
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault(); // Prevent adding the newline character
              if (currentInputValue.trim()) {
                addNote(boardId, currentInputValue); 
                handleInputChange(boardId, "");
              }
            }
            // If user presses Shift + Enter -> Naturally allows a new paragraph
          }}
          placeholder="Ducking rules, hugging blocks that don't love you
I pray you be a man with goals and point of views
Stuck in a life, where the son don't even know his popps
And the cyclical nature of doing time continues.

This is where you write your goals, diaries, and thoughts.    (Shift+Enter for new paragraph)"
          className="w-full px-5 pb-6 pt-1 bg-gray-100 border-2 border-transparent focus:border-blue-500 rounded-2xl outline-none resize-none transition-all text-gray-700"
          style={{ 
            lineHeight: '1.5',
            scrollbarWidth: 'none'
          }} 
        />
              <button onClick={() => { addNote(boardId, currentInputValue); handleInputChange(boardId, ""); }} disabled={!currentInputValue.trim()} className="w-full py-3 bg-blue-900 text-white rounded-xl font-bold">
                Save Note
              </button>
            </div>
          </div>
        );
      })}

      {/* Add Board button remains at the bottom, using the same setNewlyCreatedId */}
      {boardList.length < 10 && (
        <button onClick={async () => {
          const newId = `board-${Date.now()}`;
          await addBoard(newId);
          setNewlyCreatedId(newId);
          setTimeout(() => {
            const el = document.getElementById(`title-${newId}`);
            if (el) el.focus();
          }, 50);
        }} className="flex items-center justify-center bg-gray-50 border-4 border-dashed border-gray-300 rounded-3xl min-h-[400px] hover:border-blue-400 transition-all group">
           <div className="flex flex-col items-center gap-2">
             <span className="text-6xl text-gray-300 group-hover:text-blue-500">+</span>
             <p className="text-gray-400 group-hover:text-blue-500 font-medium">Add New Board</p>
           </div>
        </button>
      )}

               
                </div>
              </div>
                )
              : (
    // REAL FALLBACK (In case ID is something else)
    <div className="text-white p-10">Select an app to begin</div>
)
              }

         
        </div>
        )}

          
        </div>
      </div>
  )}
 
     {!hideTriggerButton && showViewButton && (
      <div className="flex items-center justify-center" style={{
      position: "absolute",
      inset: 0,
      pointerEvents: "none", 
      zIndex:1,
      }}>
    <div 
      className="relative group"
      style={{
        pointerEvents: isVisible && isClickable ? "auto" : "none",  
        opacity: isClickable ? 1 : 0.4,
        transition: "opacity 0.4s ease",
        position: "relative",
        zIndex: "auto"  ,
      }}
    >

{/* new updated code so only the freeQ window can be clicked on so the stackable windows dont be affected by th ebuttons when interacting in the window ui */}
{/* {!hideTriggerButton && showViewButton && (
  <div className="flex items-center justify-center" 
  style={{
  pointerEvents: id === "freeQ" && isVisible && isClickable && !isActive ? "auto" : "none",
  opacity: id === "freeQ" && !isActive ? (isClickable ? 1 : 0.4) : 0,
  transition: "opacity 0.4s ease",
  position: "relative",
  zIndex: "auto",
}}>
    <div 
      className="relative group"
      style={{
      pointerEvents: id === "freeQ" && isVisible && isClickable ? "auto" : "none",
      opacity: id === "freeQ" ? (isClickable ? 1 : 0.4) : 0,
      transition: "opacity 0.4s ease",
      position: "relative",
      zIndex: "auto",
    }}
    > */}
     {id === "freeQ" ? (
        <FreeQuoteButton onClick={handleButtonClick} isClickable={isClickable} />
      ) : id === "contactWindow" ? (
        <ServiceWindowButton onClick={handleButtonClick} isClickable={isClickable} />
      ) : (

   <div
      className="
             
              relative group  scale-100 xl:scale-75  "
      style={
        // og
        // { pointerEvents: isClickable ? "none" : "none", opacity: isClickable ? 0 : 0,  zIndex: "10",}
    { pointerEvents: "none", opacity: 0, zIndex: 0 }
    
    }
    >
      <button
        className="relative inline-block p-px font-bold text-white rounded-2xl shadow-2xl cursor-pointer transition-all duration-300 ease-in-out hover:scale-100 active:scale-90
                bg-transparent
                   "
                     //  bg-gradient-to-r from-blue-600 via-cyan-500 to-teal-600
                  //  hover:from-blue-500 hover:via-cyan-400 hover:to-teal-500
                  //  shadow-cyan-700 hover:shadow-cyan-500
        onClick={handleButtonClick}
        onPointerDown={(e) => e.stopPropagation()}
        style={{ cursor: isClickable ? "pointer" : "not-allowed" }}
      >
        {/* Glow effect (kept exactly the same) */}
        <span className="absolute inset-0 rounded-2xl bg-gradient-to-r from-cyan-400 via-blue-500 to-teal-600 p-[3px] -m-px opacity-70 blur-md group-hover:opacity-100 group-hover:blur-lg transition-all duration-500"></span>

        {/* Inner button content container */}
        <span className="relative block px-1 py-1 pb-1 lg:py-3 lg:pb-3 rounded-2xl bg-transparent overflow-hidden ">
          <div className="relative w-[420px] h-[350px] flex items-center justify-center">

            <svg  viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" className="w-5/5 h-auto object-contain"
            >
              {/* <!-- Notebook body --> */}
              <rect x="25" y="20" width="50" height="60" rx="4" fill="none" stroke="#667eea" stroke-width="3"/>
              
              {/* <!-- Spiral binding dots --> */}
              <circle cx="25" cy="35" r="3" fill="#667eea"/>
              <circle cx="25" cy="50" r="3" fill="#667eea"/>
              <circle cx="25" cy="65" r="3" fill="#667eea"/>
              
              {/* <!-- Pen --> */}
              {/* <line x1="78" y1="48" x2="92" y2="62" stroke="#ffd700" stroke-width="6" stroke-linecap="round"/> */}
              <line 
  x1="78" y1="48" x2="92" y2="62" 
  stroke="#ffd700" 
  strokeWidth="6" 
  strokeLinecap="round"
  transform="translate(157, 2) scale(-1, 1)" 
/>
              {/* <!-- Text lines --> */}
              <line x1="32" y1="35" x2="68" y2="35" stroke="#e2e8ff" stroke-width="4"/>
              <line x1="32" y1="50" x2="68" y2="50" stroke="#d0d9ff" stroke-width="4"/>
              <line x1="32" y1="65" x2="55" y2="65" stroke="#c0ccff" stroke-width="4"/>
            </svg>
            {/* Optional subtle dark overlay to improve contrast if needed */}
            {/* <div className="absolute inset-0 bg-black opacity-20 rounded-2xl pointer-events-none"></div> */}
          </div>
        </span>
      </button>
      
    </div>

      )}
      
    </div>
    
  </div>
  
)}

  </div>
  
</div>

</Html>
    </group>
  );
};


export default OverlayItem;















//glass baby

function GlassComponent({ geometry, position, rotation, scale }) {

  return (
    <mesh geometry={geometry} position={position} rotation={rotation} scale={scale}>

             <MeshTransmissionMaterial
          color="#444444"               // dark gray-blue tone (lighter than #222)
          transmission={0.8}            // more light passes through (less opaque)
          roughness={0.45}              // moderate softness
          thickness={0.5}               // still has density
          ior={1.3}                     // slightly softer reflections
          anisotropy={0.05}
          chromaticAberration={0.005}
        />
    </mesh>
  );
}

//white floor baby

function SquareComponent({ position, rotation, scale }) {
  return (
    <mesh
      geometry={new THREE.PlaneGeometry(1050, 900)} // Large width and length
      position={position}
      rotation={rotation}
      scale={scale}
    >
      <meshStandardMaterial color="white" side={THREE.DoubleSide} />
    </mesh>
  );
}












export function Office({ section, menuOpened, isDay, setIsAnimating, setCameraTarget, activeOverlay, setActiveOverlay, jumpToSection, ...props }) {
  const group = useRef();
  const balconyRailGroupRef = useRef();
  const deckFloorGroupRef = useRef();
  const drivewayGroupRef = useRef();
  const { nodes, materials, animations } = useGLTF("models/scene.glb");
  const texture = useTexture("textures/sceneNight.jpg");
  const nightTexture = useTexture("textures/scene.jpg"); 
  const textureVSCode = useVideoTexture("textures/vscode.mp4");
  const { actions, mixer } = useAnimations(animations, group);

  const freeQOverlayRef = useRef(null);

[texture, nightTexture].forEach((t) => {
  t.flipY = false;
  t.encoding = THREE.sRGBEncoding;
});
  texture.flipY = false;
  texture.encoding = THREE.sRGBEncoding;

useEffect(() => {
    animate(textureOpacity, section !== 3 ? 1 : 0);
    animate(glassTextureOpacity, section !== 3 ? 0.42 : 0);
    // Check the names of available animations
  console.log("Available animations:", Object.keys(actions));
    // 1. Move loopCounts and startAnimations definition to the TOP of useEffect
  const startAnimations = () => {
      Object.keys(actions).forEach((key) => {
        const action = actions[key];
        
        if (action) {
          action.reset();
          action.setLoop(THREE.LoopRepeat, 3);
          
          action.clampWhenFinished = true; 
          
          action.play();
        }
      });
    };

    if (section === 3) {
      startAnimations();
    }

    return () => {
      Object.keys(actions).forEach((key) => actions[key]?.stop());
    };
  }, [section, actions]);


const textureMaterial = new THREE.MeshStandardMaterial({
  map: isDay ? texture : nightTexture, // Toggle based on prop
  transparent: true,
  opacity: 1,
});

const textureGlassMaterial = new THREE.MeshStandardMaterial({
  map: isDay ? texture : nightTexture, // Toggle based on prop
  transparent: true,
  opacity: 0.32,
});

  const textureOpacity = useMotionValue(0);
  const glassTextureOpacity = useMotionValue(0);



  const [device, setDevice] = useState("desktop");

  useEffect(() => {
    const check = () => {
      const w = window.innerWidth;
      if (w <= 767) setDevice("mobile");
      else if (w <= 1023) setDevice("tablet");
      else setDevice("desktop");
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);




  const overlayConfig = {
    
    //roof
    balcony: {
      distanceFactor: { desktop: 19, tablet: 25, mobile: 18 },
      position: {
        
        
        desktop: [-626.128, 554.8, -72],
        tablet: [-413.128, 610.8, -72],
        
         mobile:  [-118.128, 827.5, 285.314],

      },
    },
    //seasonal
     house: {
      distanceFactor: { desktop: 15, tablet: 20, mobile: 18 },
      position: {
        
        
        desktop: [-608.128, 143.8, 322],
        tablet: [-444.128, 178.8, 322],
         mobile:  [400.128, 836, 505.314],

      },
    },

    //notes
    driveway: {
      distanceFactor: { desktop: 0.36, tablet: 0.9, mobile: 0.79 },
      position: {
        
        // desktop: [-2.91, 2.17, 0],
        // tablet: [0.128, 4, 0],
        // mobile: [0.128, 4, 0],
          desktop: section === 0 ? [0, 2, 0] : [-3.39, 2.512, 0],
        tablet:section === 0 ? [0, 2, 0] : [-7.3, 7.3, 0] ,
        mobile:section === 0 ? [0, 2, 0] : [-3.19, 7.2, 0] ,

      },
    },
    car: {
      distanceFactor: { desktop: 13, tablet: 19, mobile: 22 }, 
      position: {
        desktop: [-592.128, 20.8, 482],
        
        tablet: [-324.128, -18.8, 462],
   
         mobile:  [540.128, 81, 445.314],

      },
    },
    // music
    contact: {
      distanceFactor: { desktop: 0.36, tablet: 0.9, mobile: 0.79 },
      position: {
        // desktop: [-2.93 , 1.83, 0],
        // tablet: [-2.4 , 4, 0],
        // mobile: [-2.4 ,4, 0],
         desktop: section === 0 ? [0, 2, 0] : [-3.39, 2.512, 0],
        tablet:section === 0 ? [0, 2, 0] : [-7.3, 7.3, 0] ,
        mobile:section === 0 ? [0, 2, 0] : [-3.19, 7.2, 0] ,
      },
    },
    freeQ: {
      distanceFactor: { desktop: 0.34, tablet: 0.62, mobile: 0.72  },
      position: {
      desktop: section === 0 ? [0, 2, 0] : [-2.5, 2.512, 0],
              // tablet: [461.2, 880.1, 707.2],

        tablet:section === 0 ? [0, 2, 0] : [0, 7, 0] ,
        mobile:section === 0 ? [0, 2, 0] : [0, 7, 0] ,
      },
    },
  };


  const getOverlayProps = (id) => {
    const cfg = overlayConfig[id] || {
      distanceFactor: { desktop: 15, tablet: 25, mobile: 25 },
      position: { desktop: [0, 0, 0], tablet: [0, 0, 0], mobile: [0, 0, 0] },
    };

    return {
      distanceFactor:
        device === "mobile" || device === "tablet"
          ? cfg.distanceFactor[device]
          : cfg.distanceFactor.desktop,
      position:
        device === "mobile" || device === "tablet"
          ? cfg.position[device]
          : cfg.position.desktop,
    };
  };

  const balcony = getOverlayProps("balcony");
  const driveway = getOverlayProps("driveway");
  const house = getOverlayProps("house");
  const car = getOverlayProps("car");
  const contact = getOverlayProps("contact");
  const freeQ = getOverlayProps("freeQ");



  const isMobileOrTablet = device === "mobile" || device === "tablet";


  const modelPosition =
  device === "mobile" || device === "tablet"
    ? [-6.5, section === 3 ? -6.56 - 3: -6.56,  18.3]   // mobile + tablet
     : [-6.5, section === 3 ? -6.6 + 3: -6.6, 18];     // desktop
    // : [-9, -3, 0];    

const currentXRotation = (section === 3) ? -0.35 : (section === 0) ? -0.33 : -0.25;
const modelRotation = (section === 3) 
    // ? [currentXRotation, 4.2, 0.0]   // Unique Y and Z for Section 3
    ? [currentXRotation, Math.PI + 1.59, 0.003]   // Unique Y and Z for Section 3
    : [currentXRotation, 0.00, 0.003];

  const openOverlay = (id) => {
    if (isMobileOrTablet) {
      setActiveOverlay([id]);
    } else {
      setActiveOverlay((prev) => {
        if (!Array.isArray(prev)) prev = [];
        return prev.includes(id) ? prev : [...prev, id];
      });
    }
  };

  const closeOverlay = (id) => {
    if (isMobileOrTablet) {
      setActiveOverlay([]);
    } else {
      setActiveOverlay((prev) => {
        if (!Array.isArray(prev)) return [];
        return prev.filter((o) => o !== id);
      });
    }
  };





    const [clickedFree, setClickedFree] = useState(false);
  const [clickedQuote, setClickedQuote] = useState(false);
const [fullyOpen, setFullyOpen] = useState(false);

   const revealed = clickedFree || clickedQuote;
 




  return (
    <group ref={group} {...props} dispose={null}     position={modelPosition}
rotation={modelRotation}  scale={1} frustumCulled={false}>
    <group name="Scene">
        <group name="Cylinder004" position={[-3.693, -4.155, -4.282]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder111" geometry={nodes.Cylinder111.geometry} material={textureMaterial} />
          <mesh name="Cylinder111_1" geometry={nodes.Cylinder111_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder111_2" geometry={nodes.Cylinder111_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder007" position={[-3.693, -4.155, -4.349]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder168" geometry={nodes.Cylinder168.geometry} material={textureMaterial} />
          <mesh name="Cylinder168_1" geometry={nodes.Cylinder168_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder168_2" geometry={nodes.Cylinder168_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder057" position={[-3.693, -4.155, -4.416]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder169" geometry={nodes.Cylinder169.geometry} material={textureMaterial} />
          <mesh name="Cylinder169_1" geometry={nodes.Cylinder169_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder169_2" geometry={nodes.Cylinder169_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder058" position={[-3.693, -4.155, -4.484]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder170" geometry={nodes.Cylinder170.geometry} material={textureMaterial} />
          <mesh name="Cylinder170_1" geometry={nodes.Cylinder170_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder170_2" geometry={nodes.Cylinder170_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder059" position={[-3.693, -4.155, -4.551]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder171" geometry={nodes.Cylinder171.geometry} material={textureMaterial} />
          <mesh name="Cylinder171_1" geometry={nodes.Cylinder171_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder171_2" geometry={nodes.Cylinder171_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder060" position={[-3.693, -4.155, -4.618]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder172" geometry={nodes.Cylinder172.geometry} material={textureMaterial} />
          <mesh name="Cylinder172_1" geometry={nodes.Cylinder172_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder172_2" geometry={nodes.Cylinder172_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder061" position={[-3.693, -4.155, -4.685]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder173" geometry={nodes.Cylinder173.geometry} material={textureMaterial} />
          <mesh name="Cylinder173_1" geometry={nodes.Cylinder173_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder173_2" geometry={nodes.Cylinder173_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder062" position={[-3.693, -4.155, -4.753]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder174" geometry={nodes.Cylinder174.geometry} material={textureMaterial} />
          <mesh name="Cylinder174_1" geometry={nodes.Cylinder174_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder174_2" geometry={nodes.Cylinder174_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder063" position={[-3.693, -4.155, -4.82]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder175" geometry={nodes.Cylinder175.geometry} material={textureMaterial} />
          <mesh name="Cylinder175_1" geometry={nodes.Cylinder175_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder175_2" geometry={nodes.Cylinder175_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder064" position={[-3.693, -4.155, -4.887]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder176" geometry={nodes.Cylinder176.geometry} material={textureMaterial} />
          <mesh name="Cylinder176_1" geometry={nodes.Cylinder176_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder176_2" geometry={nodes.Cylinder176_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder065" position={[-3.693, -4.155, -4.954]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder177" geometry={nodes.Cylinder177.geometry} material={textureMaterial} />
          <mesh name="Cylinder177_1" geometry={nodes.Cylinder177_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder177_2" geometry={nodes.Cylinder177_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder066" position={[-3.693, -4.155, -5.022]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder178" geometry={nodes.Cylinder178.geometry} material={textureMaterial} />
          <mesh name="Cylinder178_1" geometry={nodes.Cylinder178_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder178_2" geometry={nodes.Cylinder178_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder067" position={[-3.693, -4.155, -5.089]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder179" geometry={nodes.Cylinder179.geometry} material={textureMaterial} />
          <mesh name="Cylinder179_1" geometry={nodes.Cylinder179_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder179_2" geometry={nodes.Cylinder179_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder068" position={[-3.693, -4.155, -5.156]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder180" geometry={nodes.Cylinder180.geometry} material={textureMaterial} />
          <mesh name="Cylinder180_1" geometry={nodes.Cylinder180_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder180_2" geometry={nodes.Cylinder180_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder069" position={[-3.693, -4.155, -5.223]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder181" geometry={nodes.Cylinder181.geometry} material={textureMaterial} />
          <mesh name="Cylinder181_1" geometry={nodes.Cylinder181_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder181_2" geometry={nodes.Cylinder181_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder070" position={[-3.693, -4.155, -5.291]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder182" geometry={nodes.Cylinder182.geometry} material={textureMaterial} />
          <mesh name="Cylinder182_1" geometry={nodes.Cylinder182_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder182_2" geometry={nodes.Cylinder182_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder071" position={[-3.693, -4.155, -5.358]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder183" geometry={nodes.Cylinder183.geometry} material={textureMaterial} />
          <mesh name="Cylinder183_1" geometry={nodes.Cylinder183_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder183_2" geometry={nodes.Cylinder183_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder072" position={[-3.693, -4.155, -5.425]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder184" geometry={nodes.Cylinder184.geometry} material={textureMaterial} />
          <mesh name="Cylinder184_1" geometry={nodes.Cylinder184_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder184_2" geometry={nodes.Cylinder184_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder073" position={[-3.693, -4.155, -5.492]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder185" geometry={nodes.Cylinder185.geometry} material={textureMaterial} />
          <mesh name="Cylinder185_1" geometry={nodes.Cylinder185_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder185_2" geometry={nodes.Cylinder185_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder074" position={[-3.693, -4.155, -5.56]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder186" geometry={nodes.Cylinder186.geometry} material={textureMaterial} />
          <mesh name="Cylinder186_1" geometry={nodes.Cylinder186_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder186_2" geometry={nodes.Cylinder186_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder075" position={[-3.693, -4.155, -5.627]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder187" geometry={nodes.Cylinder187.geometry} material={textureMaterial} />
          <mesh name="Cylinder187_1" geometry={nodes.Cylinder187_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder187_2" geometry={nodes.Cylinder187_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder076" position={[-3.693, -4.155, -5.694]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder188" geometry={nodes.Cylinder188.geometry} material={textureMaterial} />
          <mesh name="Cylinder188_1" geometry={nodes.Cylinder188_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder188_2" geometry={nodes.Cylinder188_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder077" position={[-3.693, -4.155, -5.761]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder189" geometry={nodes.Cylinder189.geometry} material={textureMaterial} />
          <mesh name="Cylinder189_1" geometry={nodes.Cylinder189_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder189_2" geometry={nodes.Cylinder189_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder078" position={[-3.693, -4.155, -5.829]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder190" geometry={nodes.Cylinder190.geometry} material={textureMaterial} />
          <mesh name="Cylinder190_1" geometry={nodes.Cylinder190_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder190_2" geometry={nodes.Cylinder190_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder079" position={[-3.693, -4.155, -5.896]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder191" geometry={nodes.Cylinder191.geometry} material={textureMaterial} />
          <mesh name="Cylinder191_1" geometry={nodes.Cylinder191_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder191_2" geometry={nodes.Cylinder191_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder080" position={[-3.693, -4.155, -5.963]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder192" geometry={nodes.Cylinder192.geometry} material={textureMaterial} />
          <mesh name="Cylinder192_1" geometry={nodes.Cylinder192_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder192_2" geometry={nodes.Cylinder192_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder081" position={[-3.693, -4.155, -6.03]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder193" geometry={nodes.Cylinder193.geometry} material={textureMaterial} />
          <mesh name="Cylinder193_1" geometry={nodes.Cylinder193_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder193_2" geometry={nodes.Cylinder193_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder082" position={[-3.693, -4.155, -6.098]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder194" geometry={nodes.Cylinder194.geometry} material={textureMaterial} />
          <mesh name="Cylinder194_1" geometry={nodes.Cylinder194_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder194_2" geometry={nodes.Cylinder194_2.geometry} material={textureMaterial} />
        </group>
        <group name="Cylinder083" position={[-3.693, -4.155, -6.165]} scale={[0.037, 0.532, 0.037]}>
          <mesh name="Cylinder195" geometry={nodes.Cylinder195.geometry} material={textureMaterial} />
          <mesh name="Cylinder195_1" geometry={nodes.Cylinder195_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder195_2" geometry={nodes.Cylinder195_2.geometry} material={textureMaterial} />
        </group>
        <mesh name="Vert" geometry={nodes.Vert.geometry} material={textureMaterial} position={[-0.051, -5.859, -5.203]} />
        <mesh name="Cube005" geometry={nodes.Cube005.geometry} material={textureMaterial} position={[-3.694, -4.155, -5.223]} scale={[0.077, 1.024, 1.011]} />
        <mesh name="deckrailing00001" geometry={nodes.deckrailing00001.geometry} material={textureMaterial} />
        <mesh name="deckrailing00002" geometry={nodes.deckrailing00002.geometry} material={textureMaterial} />
        <mesh name="deckrailing00003" geometry={nodes.deckrailing00003.geometry} material={textureMaterial} />
        <mesh name="deckrailing00004" geometry={nodes.deckrailing00004.geometry} material={textureMaterial} />
        <mesh name="deckrailing00005" geometry={nodes.deckrailing00005.geometry} material={textureMaterial} />
        <mesh name="deckrailing00006" geometry={nodes.deckrailing00006.geometry} material={textureMaterial} />
        <mesh name="deck001" geometry={nodes.deck001.geometry} material={textureMaterial} />
        <mesh name="deckrailing00" geometry={nodes.deckrailing00.geometry} material={textureMaterial} />
        <mesh name="deckrailing001" geometry={nodes.deckrailing001.geometry} material={textureMaterial} />
        <mesh name="topRail000" geometry={nodes.topRail000.geometry} material={textureMaterial} />
        <mesh name="topRail001" geometry={nodes.topRail001.geometry} material={textureMaterial} />
        <mesh name="topRail002" geometry={nodes.topRail002.geometry} material={textureMaterial} />
        <mesh name="topRail006" geometry={nodes.topRail006.geometry} material={textureMaterial} position={[0.025, 0, -0.015]} />
        <mesh name="stairs" geometry={nodes.stairs.geometry} material={textureMaterial} />
        <mesh name="topRail001001" geometry={nodes.topRail001001.geometry} material={textureMaterial} position={[-3.604, 6.463, -0.862]} />
        <mesh name="Plane005" geometry={nodes.Plane005.geometry} material={textureMaterial} position={[0.751, -5.959, -5.203]} scale={[1, 1, 0.997]} />
        <mesh name="Plane006" geometry={nodes.Plane006.geometry} material={textureMaterial} />
        <mesh name="Plane007" geometry={nodes.Plane007.geometry} material={textureMaterial} position={[-1.276, -5.959, -5.205]} scale={[2.215, 1.038, 1.038]} />
        <mesh name="Plane013" geometry={nodes.Plane013.geometry} material={textureMaterial} position={[-3.587, -5.326, -6.307]} />
        <mesh name="Plane016" geometry={nodes.Plane016.geometry} material={textureMaterial} position={[-1.276, -5.499, -5.097]} scale={[2.032, 0.961, 1.038]} />
        <mesh name="Plane017" geometry={nodes.Plane017.geometry} material={textureMaterial} position={[-3.568, -5.863, -5.205]} scale={[2.215, 1.038, 0.931]} />
        <mesh name="Plane008" geometry={nodes.Plane008.geometry} material={textureMaterial} position={[-3.602, -5.305, -5.205]} scale={[2.215, 1.038, 0.931]} />
        <group name="building">
          <mesh name="Cube009" geometry={nodes.Cube009.geometry} material={textureMaterial} />
          <mesh name="Cube009_1" geometry={nodes.Cube009_1.geometry} material={textureMaterial} />
          <mesh name="Cube009_2" geometry={nodes.Cube009_2.geometry} material={textureMaterial} />
          <mesh name="Cube009_3" geometry={nodes.Cube009_3.geometry} material={textureMaterial} />
          <mesh name="Cube009_4" geometry={nodes.Cube009_4.geometry} material={textureMaterial} />
        </group>
        <mesh name="door" geometry={nodes.door.geometry} material={textureMaterial} />
        <group name="cielingBuilding">
          <mesh name="Cube012" geometry={nodes.Cube012.geometry} material={textureMaterial} />
          <mesh name="Cube012_1" geometry={nodes.Cube012_1.geometry} material={textureMaterial} />
          <mesh name="Cube012_2" geometry={nodes.Cube012_2.geometry} material={textureMaterial} />
          <mesh name="Cube012_3" geometry={nodes.Cube012_3.geometry} material={textureMaterial} />
        </group>
        <mesh name="doorHandle" geometry={nodes.doorHandle.geometry} material={textureMaterial} />
        <mesh name="Plane" geometry={nodes.Plane.geometry} material={textureMaterial} position={[0.275, 0, -0.446]} scale={[1, 1, 0.999]} />
        <mesh name="Plane001" geometry={nodes.Plane001.geometry} material={textureMaterial} position={[0.275, 0, -0.441]} />
        <mesh name="building001" geometry={nodes.building001.geometry} material={textureMaterial} />
        <mesh name="cover001" geometry={nodes.cover001.geometry} material={textureMaterial} />
        <mesh name="cover004" geometry={nodes.cover004.geometry} material={textureMaterial} />
        <mesh name="Cube" geometry={nodes.Cube.geometry} material={textureMaterial} />
        <mesh name="Cube001" geometry={nodes.Cube001.geometry} material={textureMaterial} />
        <mesh name="Cube002" geometry={nodes.Cube002.geometry} material={textureMaterial} />
        <mesh name="Cylinder" geometry={nodes.Cylinder.geometry} material={textureMaterial} />
        <mesh name="Cylinder001" geometry={nodes.Cylinder001.geometry} material={textureMaterial} />
        <mesh name="cielinVernt00001" geometry={nodes.cielinVernt00001.geometry} material={textureMaterial} position={[-2.585, 6.467, -1.355]} rotation={[0, -Math.PI / 2, 0]} scale={[1.097, 0.902, 0.788]} />
        <mesh name="Cube004" geometry={nodes.Cube004.geometry} material={textureMaterial} position={[-0.531, 0, 0.464]} />
        <group name="Cylinder003" position={[-0.531, 0, 0.464]}>
          <mesh name="Cylinder004_1" geometry={nodes.Cylinder004_1.geometry} material={textureMaterial} />
          <mesh name="Cylinder004_2" geometry={nodes.Cylinder004_2.geometry} material={textureMaterial} />
        </group>
        <mesh name="Cylinder006" geometry={nodes.Cylinder006.geometry} material={textureMaterial} position={[-0.623, 0, 0]} />
        <mesh name="Cylinder010" geometry={nodes.Cylinder010.geometry} material={textureMaterial} position={[-2.76, 7.024, -1.759]} rotation={[0, -Math.PI / 2, 0]} scale={[0.072, 0.035, 0.072]} />
        <group name="Plane002" position={[0, 0, 0.064]}>
          <mesh name="Plane004_1" geometry={nodes.Plane004_1.geometry} material={textureMaterial} />
          <mesh name="Plane004_2" geometry={nodes.Plane004_2.geometry} material={textureMaterial} />
        </group>
        <mesh name="Plane003" geometry={nodes.Plane003.geometry} material={textureMaterial} position={[0, 0, 0.064]} />
        <mesh name="Plane004" geometry={nodes.Plane004.geometry} material={textureMaterial} position={[0, 0, 0.064]} />
        <mesh name="cover006" geometry={nodes.cover006.geometry} material={textureMaterial} />
        <group name="group1646369301006" position={[2.685, -0.772, -2.356]} rotation={[2.887, 0.231, 3.046]} scale={0.261}>
          <mesh name="mesh1646369301007" geometry={nodes.mesh1646369301007.geometry} material={textureMaterial} />
          <mesh name="mesh1646369301007_1" geometry={nodes.mesh1646369301007_1.geometry} material={textureMaterial} />
          <mesh name="mesh1646369301007_2" geometry={nodes.mesh1646369301007_2.geometry} material={textureMaterial} />
          <mesh name="mesh1646369301007_3" geometry={nodes.mesh1646369301007_3.geometry} material={textureMaterial} />
        </group>
        <mesh name="Orchid_mesh" geometry={nodes.Orchid_mesh.geometry} material={textureMaterial} position={[1.575, -5.954, -3.786]} rotation={[-Math.PI, 1.039, -Math.PI]} scale={0.098} />
        <mesh name="tavble" geometry={nodes.tavble.geometry} material={textureMaterial} position={[0.26, 6.808, -2.908]} scale={[0.829, 1.098, 0.829]} />

        {/* <mesh name="monitor" geometry={nodes.monitor.geometry} material={textureMaterial} position={[0.217, 7.15, -3.135]} scale={[0.081, 0.161, 0.024]} /> */}
        
        <mesh name="mouseKeyboard" geometry={nodes.mouseKeyboard.geometry} material={textureMaterial} position={[0.255, 7.022, -2.714]} rotation={[-Math.PI / 2, Math.PI / 2, 0]} scale={[0.081, 0.119, 0.084]} />
        <group name="couch" position={[1.569, 6.375, 2.226]} scale={1.918}>
          <mesh name="mesh198131767" geometry={nodes.mesh198131767.geometry} material={textureMaterial} />
          <mesh name="mesh198131767_1" geometry={nodes.mesh198131767_1.geometry} material={textureMaterial} />
          <mesh name="mesh198131767_2" geometry={nodes.mesh198131767_2.geometry} material={textureMaterial} />
          <mesh name="mesh198131767_3" geometry={nodes.mesh198131767_3.geometry} material={textureMaterial} />
          <mesh name="mesh198131767_4" geometry={nodes.mesh198131767_4.geometry} material={textureMaterial} />
          <mesh name="mesh198131767_5" geometry={nodes.mesh198131767_5.geometry} material={textureMaterial} />
        </group>
        <group name="Box003" position={[4.13, -5.92, -2.078]} rotation={[-Math.PI, 0.441, -Math.PI]} scale={0.017}>
          <mesh name="Box003_1" geometry={nodes.Box003_1.geometry} material={textureMaterial} />
          <mesh name="Box003_1_1" geometry={nodes.Box003_1_1.geometry} material={textureMaterial} />
          <mesh name="Box003_1_2" geometry={nodes.Box003_1_2.geometry} material={textureMaterial} />
          <mesh name="Box003_1_3" geometry={nodes.Box003_1_3.geometry} material={textureMaterial} />
        </group>
        <group name="FlowerPot2" position={[3.986, 1.181, -0.723]} rotation={[0, 0.635, 0]}>
          <mesh name="FlowerPot2_1" geometry={nodes.FlowerPot2_1.geometry} material={textureMaterial} />
          <mesh name="FlowerPot2_2" geometry={nodes.FlowerPot2_2.geometry} material={textureMaterial} />
          <mesh name="FlowerPot2_3" geometry={nodes.FlowerPot2_3.geometry} material={textureMaterial} />
          <mesh name="FlowerPot2_4" geometry={nodes.FlowerPot2_4.geometry} material={textureMaterial} />
        </group>
        <group name="FlowerPot4001" position={[4.04, -4.869, -1.468]} rotation={[0, 1.286, 0]}>
          <mesh name="FlowerPot4004" geometry={nodes.FlowerPot4004.geometry} material={textureMaterial} />
          <mesh name="FlowerPot4004_1" geometry={nodes.FlowerPot4004_1.geometry} material={textureMaterial} />
          <mesh name="FlowerPot4004_2" geometry={nodes.FlowerPot4004_2.geometry} material={textureMaterial} />
        </group>
        <group name="FlowerPot4003" position={[-2.757, 7.038, -2.937]} rotation={[-Math.PI, 0.856, -Math.PI]}>
          <mesh name="FlowerPot4003_1" geometry={nodes.FlowerPot4003_1.geometry} material={textureMaterial} />
          <mesh name="FlowerPot4003_2" geometry={nodes.FlowerPot4003_2.geometry} material={textureMaterial} />
          <mesh name="FlowerPot4003_3" geometry={nodes.FlowerPot4003_3.geometry} material={textureMaterial} />
        </group>
        <group name="FlowerPot6" position={[2.282, -4.736, -3.95]} rotation={[-Math.PI, 0.867, -Math.PI]} scale={1.365}>
          <mesh name="FlowerPot6_1" geometry={nodes.FlowerPot6_1.geometry} material={textureMaterial} />
          <mesh name="FlowerPot6_2" geometry={nodes.FlowerPot6_2.geometry} material={textureMaterial} />
          <mesh name="FlowerPot6_3" geometry={nodes.FlowerPot6_3.geometry} material={textureMaterial} />
          <mesh name="FlowerPot6_4" geometry={nodes.FlowerPot6_4.geometry} material={textureMaterial} />
        </group>
        <group name="GeoSphere001" position={[4.147, -5.92, -2.042]} rotation={[-Math.PI, 1.109, -Math.PI]} scale={0.015}>
          <mesh name="GeoSphere001_1" geometry={nodes.GeoSphere001_1.geometry} material={textureMaterial} />
          <mesh name="GeoSphere001_1_1" geometry={nodes.GeoSphere001_1_1.geometry} material={textureMaterial} />
        </group>
        <group name="GeoSphere001001" position={[4.518, -4.894, 0.971]} rotation={[-Math.PI, 0.469, -Math.PI]} scale={0.007}>
          <mesh name="GeoSphere001_1001" geometry={nodes.GeoSphere001_1001.geometry} material={textureMaterial} />
          <mesh name="GeoSphere001_1001_1" geometry={nodes.GeoSphere001_1001_1.geometry} material={textureMaterial} />
        </group>
        <mesh name="HibiscusFlower_mesh001" geometry={nodes.HibiscusFlower_mesh001.geometry} material={textureMaterial} position={[4.518, -4.734, 0.971]} scale={0.024} />
        <mesh name="Plane010" geometry={nodes.Plane010.geometry} material={textureMaterial} position={[4.313, -4.597, 3.923]} rotation={[-0.487, -1.25, -1.128]} scale={0.165} />
        <mesh name="Plane011" geometry={nodes.Plane011.geometry} material={textureMaterial} position={[-3.759, -4.597, -2.913]} rotation={[-0.487, -1.25, -1.128]} scale={0.165} />
        <group name="FlowerPot2001" position={[-1.734, -3.647, -3.952]} rotation={[0, 0.635, 0]}>
          <mesh name="FlowerPot2001_1" geometry={nodes.FlowerPot2001_1.geometry} material={textureMaterial} />
          <mesh name="FlowerPot2001_2" geometry={nodes.FlowerPot2001_2.geometry} material={textureMaterial} />
          <mesh name="FlowerPot2001_3" geometry={nodes.FlowerPot2001_3.geometry} material={textureMaterial} />
          <mesh name="FlowerPot2001_4" geometry={nodes.FlowerPot2001_4.geometry} material={textureMaterial} />
        </group>



                    <mesh name="monitor" geometry={nodes.monitor.geometry} material={textureMaterial} position={[0.217, 7.15, -3.135]} scale={[0.081, 0.161, 0.024]} >
                  
                                        {/* <mesh position={freeQ.position} visible={false}   name="freeQ-overlay-anchor"
                                      onClick={() => {
                                        if (fullyOpen) {
                                          setClickedFree(false);
                                          setClickedQuote(false);
                                          setFullyOpen(false);
                                          return;
                                        }

                                        setClickedFree(true);
                                        setClickedQuote(true);
                                      }}
                                    >
                                      <OverlayItem
                                        section={section}
                                         jumpToSection={jumpToSection}
                                              goToSection={1.3}
                                        ref={freeQOverlayRef}  // ← For menu button linkinkg
                                        id="freeQ"                      
                                          key="freeQ"
                                        className="freeQ-overlay"
                                          setActiveOverlay={setActiveOverlay}
                                          activeOverlay={activeOverlay}
                                        openOverlay={openOverlay}
                                          closeOverlay={closeOverlay}
                                          device={device}  
                                          rotation={[Math.PI / 2, -Math.PI / 2, 0]}
                                        position={[0, 0, 0]}
                                        distanceFactor={freeQ.distanceFactor}
                                          title="Free Cock Suck"
                                          description="Customize your sucking and recieve a call or email from us!"
                                          price="150-300"
                                          bgColor="bg-yellow-500"
                                src="/textures/sexyCleaning.jpeg"
                                        /></mesh> */}
  <mesh 
    position={freeQ.position} 
    visible={true}  // Now controlled by the condition
    name="freeQ-overlay-anchor"
    onClick={() => {
      if (fullyOpen) {
        setClickedFree(false);
        setClickedQuote(false);
        setFullyOpen(false);
        return;
      }

      setClickedFree(true);
      setClickedQuote(true);
    }}
  >
    <OverlayItem
      section={section}
      jumpToSection={jumpToSection}
      goToSection={1.3}
      ref={freeQOverlayRef}
      id="freeQ"                      
      key="freeQ"
      className="freeQ-overlay"
      setActiveOverlay={setActiveOverlay}
      activeOverlay={activeOverlay}
      openOverlay={openOverlay}
      closeOverlay={closeOverlay}
      device={device}  
      rotation={[Math.PI / 2, -Math.PI / 2, 0]}
      position={[0, 0, 0]}
      distanceFactor={freeQ.distanceFactor}
      title="Home Page"
              description="Customize All Clocks by DOUBLE TAPPING"
      price="150-300"
      bgColor="bg-yellow-500"
      src="/textures/sexyCleaning.jpeg"
    />
  </mesh>
                                    <mesh
                                        position={driveway.position}  
                                        visible={false} 
                                        name="driveway-overlay-anchor"
                                      >
                                        <OverlayItem
                                          section={section}
                                              jumpToSection={jumpToSection}
                                                projectIndex={3}
                                              goToSection={1.3}

                                          id="notes"
                                          key="notes"
                                          position={[0, 0, 0]}       
                                          rotation={[Math.PI / 2, -Math.PI / 2, 0]}
                                          setActiveOverlay={setActiveOverlay}
                                          distanceFactor={driveway.distanceFactor}          
                                          activeOverlay={activeOverlay}
                                          openOverlay={openOverlay}
                                          closeOverlay={closeOverlay}
                                          device={device} 
                                          title="Notetaking App"
                                          description="Double click/tap on each note to EDIT or DELETE"
                                          price="300-600"
                                          bgColor="bg-blue-500"
                                      src="/textures/sexyCleaning.jpeg"
                                        />
                                  </mesh>
                                  <mesh position={contact.position} visible={false}   name="contact-overlay-anchor"
                                                              >
                                                                    
                                      <OverlayItem
                                        section={section}
                                        jumpToSection={jumpToSection}
                                        goToSection={3.9}    
                                        id="contactWindow"                    
                                        key="contactWindow"
                                        setActiveOverlay={setActiveOverlay}
                                        activeOverlay={activeOverlay}
                                        openOverlay={openOverlay}
                                        closeOverlay={closeOverlay}
                                        device={device}  
                                        rotation={[Math.PI / 2, -Math.PI / 2, 0]}
                                        position={[0, 0, 0]}
                                        distanceFactor={contact.distanceFactor}
                                        title="Music App"
                                        description="Login to start Uploading your MP3 files"
                                        price="ssn 3938 2938 298"
                                        bgColor="bg-yellow-500"
                                        src="/textures/sirmur2025.png"
                                      />

                                            </mesh>
                    </mesh>


                                                              <mesh position={balcony.position} visible={false}   name="balcony-overlay-anchor"
                                                              >
                                                                {/* [1.2, -900.1, 257.2] */}
                                                                    <OverlayItem
                                                                      section={section}
                                                                      jumpToSection={jumpToSection}
                                                                        projectIndex={2}
                                                                      goToSection={1.3}

                                                                      id="balcony"                    
                                                                        key="balcony"
                                                                  setActiveOverlay={setActiveOverlay}
                                                                  activeOverlay={activeOverlay}
                                                              openOverlay={openOverlay}
                                                                        closeOverlay={closeOverlay}
                                                                        device={device}  
                                                                        rotation={[Math.PI / 2, -Math.PI / 2, 0]}
                                                                      position={[0, 0, 0]}
                                                                      distanceFactor={balcony.distanceFactor}
                                                                        title="Gutter Cleaning"
                                                                        description="Big Fat Ass scrub"
                                                                        price="75-200"
                                                                        bgColor="bg-yellow-500"
                                                              src="/textures/sexyCleaning.jpeg"
                                                                      />
                                                                      </mesh>

                                                                      {/* INVISIBLE ANCHOR FOR Notes OVERLAY — this is the magic */}
                                                              <mesh
                                                                position={driveway.position}  
                                                                visible={false} 
                                                                name="driveway-overlay-anchor"
                                                              >
                                                                <OverlayItem
                                                                  section={section}
                                                                      jumpToSection={jumpToSection}
                                                                        projectIndex={3}
                                                                      goToSection={1.3}

                                                                  id="driveway"
                                                                  key="driveway"
                                                                  position={[0, 0, 0]}       
                                                                  rotation={[Math.PI / 2, -Math.PI / 2, 0]}
                                                                  setActiveOverlay={setActiveOverlay}
                                                                  distanceFactor={driveway.distanceFactor}          
                                                                  activeOverlay={activeOverlay}
                                                                  openOverlay={openOverlay}
                                                                  closeOverlay={closeOverlay}
                                                                  device={device} 
                                                                  title="Roof Soft Washing"
                                                                  description="Oil stains soft washed and algae removed."
                                                                  price="300-600"
                                                                  bgColor="bg-blue-500"
                                                              src="/textures/sexyCleaning.jpeg"
                                                                />
                                                              </mesh>
                                                              <mesh position={house.position} visible={false}   name="house-overlay-anchor"
                                                              >
                                                                    <OverlayItem
                                                                      section={section}
                                                                      jumpToSection={jumpToSection}
                                                                        projectIndex={1}
                                                                        goToSection={1.3}

                                                                      id="house"                    
                                                                        key="house"
                                                                  setActiveOverlay={setActiveOverlay}
                                                                  activeOverlay={activeOverlay}
                                                              openOverlay={openOverlay}
                                                                        closeOverlay={closeOverlay}
                                                                        device={device}  
                                                                        rotation={[Math.PI / 2, -Math.PI / 2, 0]}
                                                                      position={[0, 0, 0]}
                                                                      distanceFactor={house.distanceFactor}
                                                                        title="Seasonal Maitenance"
                                                                        description="Raking Leaves, picking cotton"
                                                                        price="250-500"
                                                                        bgColor="bg-yellow-500"
                                                              src="/textures/sexyCleaning.jpeg"
                                                                      /></mesh>
                                                                      <mesh position={car.position} visible={false}   name="car-overlay-anchor"
                                                              >
                                                                    <OverlayItem
                                                                      section={section}
                                                                      jumpToSection={jumpToSection}
                                                                        projectIndex={0}
                                                                        goToSection={1.3}

                                                                      id="car"                    
                                                                        key="car"
                                                                  setActiveOverlay={setActiveOverlay}
                                                                  activeOverlay={activeOverlay}
                                                              openOverlay={openOverlay}
                                                                        closeOverlay={closeOverlay}
                                                                        device={device}  
                                                                        rotation={[Math.PI / 2, -Math.PI / 2, 0]}
                                                                      position={[0, 0, 0]}
                                                                      distanceFactor={car.distanceFactor}
                                                                        title="Home Soft-Washing"
                                                                        description="We love cleaning big boy homes boi"
                                                                        price="50-300"
                                                                        bgColor="bg-yellow-500"
                                                              src="/textures/sexyCleaning.jpeg"
                                                                      /></mesh>
                                                                      
                                                                      <mesh position={freeQ.position} visible={false}  name="freeQ-overlay-anchor"
                                                                onClick={() => {
                                                                  if (fullyOpen) {
                                                                    setClickedFree(false);
                                                                    setClickedQuote(false);
                                                                    setFullyOpen(false);
                                                                    return;
                                                                  }

                                                                  setClickedFree(true);
                                                                  setClickedQuote(true);
                                                                }}
                                                              >
                                                                    <OverlayItem
                                                                      section={section}
                                                                      ref={freeQOverlayRef}  // ← For menu button linkinkg
                                                                      id="freeQ"                      
                                                                        key="freeQ"
                                                                className="freeQ-overlay"
                                                                  setActiveOverlay={setActiveOverlay}
                                                                  activeOverlay={activeOverlay}
                                                              openOverlay={openOverlay}
                                                                        closeOverlay={closeOverlay}
                                                                        device={device}  
                                                                        rotation={[Math.PI / 2, -Math.PI / 2, 0]}
                                                                      position={[0, 0, 0]}
                                                                      distanceFactor={freeQ.distanceFactor}
                                                                        title="Free Quote"
                                                                        description="Customize your quote and recieve a call or email from us!"
                                                                        price="150-300"
                                                                        bgColor="bg-yellow-500"
                                                              src="/textures/sexyCleaning.jpeg"
                                                                      /></mesh>
                          
      </group>
      </group>
    
  );
}

useGLTF.preload("models/scene.glb");




// OG NOTES
// const NoteItem = ({ note, onRemove, theme }) => {


//   const [sizeLevel, setSizeLevel] = useState(0); // 0 to 3
//   const sizeClasses = [
//     "text-xl",   // Base (Level 0)
//     "text-2xl",  // Level 1
//     "text-3xl",  // Level 2
//     "text-4xl"   // Level 3
//   ];

//   // Handle the countdown logic
//   const [isDeleting, setIsDeleting] = useState(false);
//   const [countdown, setCountdown] = useState(5);
//   const timerRef = useRef(null);


//   const [showTooltip, setShowTooltip] = useState(false);
//   const [isEditing, setIsEditing] = useState(false);
//   const [editValue, setEditValue] = useState(note);
  
//   // Zustand actions
//   const editNote = useStore((state) => state.editNote);
//   const removeNote = useStore((state) => state.removeNote);
  

  
// const onRemoveRef = useRef(onRemove);

// useEffect(() => {
//     onRemoveRef.current = onRemove;
//   }, [onRemove]);



// useEffect(() => {
//     if (isDeleting && countdown > 0) {
//       timerRef.current = setTimeout(() => {
//         setCountdown(prev => prev - 1);
//       }, 1000);
//     } else if (isDeleting && countdown === 0) {
//       // Call the version of the function from the Ref
//       onRemoveRef.current();
//       setIsDeleting(false); // Reset state
//     }
//     return () => clearTimeout(timerRef.current);
//   }, [isDeleting, countdown]); 




//   const startDelete = (e) => {
//     e.stopPropagation();
//     setIsDeleting(true);
//     setCountdown(5);
//   };

//   const cancelDelete = (e) => {
//     e.stopPropagation(); // Prevent trigger issues
//     setIsDeleting(false);
// if (timerRef.current) clearTimeout(timerRef.current); 
//  setCountdown(5);
//   };

//   // Helper to extract the color name for hover states
//   // e.g., "border-blue-400" -> "bg-blue-400"
//   const hoverBgColor = theme.border.replace('border-green-400', 'bg-');

//   return (
//     <div className={`group relative p-4 ${theme.bg} border-l-4 ${theme.border} rounded-r-lg text-gray-700 shadow-sm text-left transition-all duration-300`}>
      
//       {/* Note Text */}
//       <div className={`${sizeClasses[sizeLevel]} transition-all duration-200 break-words pr-12`}>
//         {note}
//       </div>

//       {/* Delete Overlay */}
//       {isDeleting && (
//         <div 
//           onClick={cancelDelete}
//           className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black/70 rounded-r-lg cursor-pointer animate-pulse"
//         >
//           <p className="text-white font-black text-xl text-center px-4 leading-tight">
//             NOTE WILL DELETE IN {countdown} SECONDS
//           </p>
//           <p className="text-yellow-400 font-bold text-sm mt-2 uppercase tracking-widest">
//             Click anywhere to Undo
//           </p>
//         </div>
//       )}

//       {/* Size Controls - Themed */}
//       {!isDeleting && (
//         <div 
//           className="absolute flex flex-col gap-2 opacity-0 group-hover:opacity-100 transition-opacity"
//           style={{ top: "45px", right: "8px" }}
//         >
//           {sizeLevel < 3 && (
//             <button 
//               onClick={() => setSizeLevel(prev => prev + 1)}
//               className={`w-10 h-10 flex items-center justify-center bg-white border ${theme.border} rounded-full ${theme.text} hover:${hoverBgColor} hover:text-white font-bold text-xl shadow-sm transition-colors`}
//             >
//               +
//             </button>
//           )}
//           {sizeLevel > 0 && (
//             <button 
//               onClick={() => setSizeLevel(prev => prev - 1)}
//               className={`w-10 h-10 flex items-center justify-center bg-white border ${theme.border} rounded-full ${theme.text} hover:${hoverBgColor} hover:text-white font-bold text-xl shadow-sm transition-colors`}
//             >
//               −
//             </button>
//           )}
//         </div>
//       )}

//       {/* Delete Button */}
//       {!isDeleting && (
//         <button 
//           onClick={startDelete} 
//           className="text-2xl absolute top-2 right-4 opacity-0 group-hover:opacity-100 text-gray-400 hover:text-red-500 transition-all"
//         >
//           ✕
//         </button>
//       )}
//     </div>
//   );
// };

const NoteItem = ({ note, noteIdx, boardId, theme }) => {
  const [showTooltip, setShowTooltip] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(note);
  // const [sizeLevel, setSizeLevel] = useState(0);
  const [isDeleting, setIsDeleting] = useState(false);
  const [countdown, setCountdown] = useState(5);
  
  const tooltipRef = useRef(null); // Ref for the Tooltip Box
  const deleteTimerRef = useRef(null);
  const touchTimerRef = useRef(null);


  // If the note is an old string, default to size 0. If it's an object, use note.text
  const noteText = typeof note === 'string' ? note : note.text;
  const noteSize = typeof note === 'string' ? 0 : (note.size || 0);

  // const editNote = useStore((state) => state.editNote);
  const removeNote = useStore((state) => state.removeNote);
const setNoteSize = useStore((state) => state.setNoteSize); // Get the new action
const editNoteAction = useStore((state) => state.editNote); // Rename to avoid confusion

  const sizeClasses = ["text-3xl", "text-5xl", "text-7xl", "text-9xl"];

// Sync editValue when the note text changes from the cloud
  useEffect(() => {
    setEditValue(noteText);
  }, [noteText]);
  // --- 1. THE FIX: GLOBAL CLICK-AWAY LOGIC ---
  useEffect(() => {
    const handleClickOutside = (event) => {
      // If the tooltip is open AND we click something that is NOT inside the tooltipRef
      if (showTooltip && tooltipRef.current && !tooltipRef.current.contains(event.target)) {
        setShowTooltip(false);
      }
    };

    if (showTooltip) {
      // Use mousedown/touchstart instead of click for faster response
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [showTooltip]);

  // --- 2. DELETION TIMER ---
  useEffect(() => {
    if (isDeleting && countdown > 0) {
      deleteTimerRef.current = setTimeout(() => setCountdown(prev => prev - 1), 1000);
    } else if (isDeleting && countdown === 0) {
      removeNote(boardId, noteIdx);
      setIsDeleting(false);
    }
    return () => clearTimeout(deleteTimerRef.current);
  }, [isDeleting, countdown, boardId, noteIdx, removeNote]);

const handleHoldStart = (e) => {
    // Prevent default context menu on long-press for mobile
    // e.preventDefault(); 
    
    // Clear any existing timer just in case
    if (touchTimerRef.current) clearTimeout(touchTimerRef.current);
    
    touchTimerRef.current = setTimeout(() => {
      setShowTooltip(true);
    }, 400); // 600ms hold time
  };

const handleHoldEnd = (e) => {
    if (touchTimerRef.current) {
      clearTimeout(touchTimerRef.current);
      
      // If the tooltip just opened, we want to prevent the 
      // 'click' or 'mouseup' from reaching the document and closing it.
      if (showTooltip) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  };
  // const handleSave = () => {
  //   if (editValue.trim()) {
  //     editNote(boardId, noteIdx, editValue);
  //     setIsEditing(false);
  //     setShowTooltip(false);
  //   }
  // };
  const handleSave = () => {
  if (editValue.trim()) {
    // Call the renamed action
    editNoteAction(boardId, noteIdx, editValue); 
    setIsEditing(false);
    setShowTooltip(false);
  }
};

  if (isEditing) {
    return (
      <div className="bg-white p-4 rounded-2xl border-2 border-black shadow-xl animate-in fade-in zoom-in-95 duration-200 z-10 relative">
        <textarea 
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          className="w-full bg-transparent outline-none text-gray-800 min-h-[250px] lg:min-h-[254px] text-[50px] lg:text-[31px] resize-none leading-relaxed"
          autoFocus
        />
        <div className="flex justify-end gap-2 mt-2">
          <button onClick={() => setIsEditing(false)} className="text-xs font-bold text-gray-400 px-2">Cancel</button>
          <button onClick={handleSave} className="bg-black text-white px-5 py-2 rounded-xl text-xs font-bold shadow-md">Update</button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative group">
      {/* THE NOTE CARD */}
      <div 
      onDoubleClick={(e) => {
           e.stopPropagation();
           setShowTooltip(true);
        }}
     // Mouse Events
        onMouseDown={handleHoldStart}
        onMouseUp={(e) => handleHoldEnd(e)}
        onMouseLeave={(e) => handleHoldEnd(e)} 
        
        // Touch Events
        onTouchStart={handleHoldStart}
        onTouchEnd={(e) => handleHoldEnd(e)}
        onContextMenu={(e) => e.preventDefault()} // <-- Add this to stop mobile system menus

        className={`p-5 rounded-2xl cursor-pointer transition-all duration-300 hover:ring-1 hover:ring-black active:scale-[0.98] text-left relative
          ${theme?.bg || 'bg-gray-100'} ${theme?.text || 'text-gray-800'} border-l-4 ${theme?.border || 'border-gray-300'}`}
      >
        {/* <div className={`${sizeClasses[sizeLevel]} transition-all duration-200 break-words pr-10`} style={{ whiteSpace: 'pre-wrap' }}>
          {note}
        </div> */}
        <div className={`${sizeClasses[noteSize]} transition-all duration-200 break-words pr-10`} style={{ whiteSpace: 'pre-wrap' }}>
          {noteText}
        </div>
        {isDeleting && (
          <div onClick={(e) => { e.stopPropagation(); setIsDeleting(false); clearTimeout(deleteTimerRef.current); }}
            className="absolute inset-0 z-[60] flex flex-col items-center justify-center bg-black/80 backdrop-blur-sm rounded-2xl animate-in fade-in cursor-pointer">
            <p className="text-white font-black text-lg">DELETING IN {countdown}...</p>
            <p className="text-yellow-400 text-xs font-bold uppercase">Tap to Undo</p>
          </div>
        )}

        {!isDeleting && (
          <div className="absolute flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity right-2 top-2 lg:top-1 z-10 select-none">
          <button onClick={(e) => { 
                e.stopPropagation(); 
                if(noteSize < 3) setNoteSize(boardId, noteIdx, noteSize + 1); 
              }}
              className="w-14 h-14 lg:w-10 lg:h-10 flex items-center justify-center bg-white border border-gray-200 rounded-full shadow-sm hover:bg-black hover:text-white transition-colors font-bold">+</button>
            <button onClick={(e) => { 
                e.stopPropagation(); 
                if(noteSize > 0) setNoteSize(boardId, noteIdx, noteSize - 1); 
              }}
              className="w-14 h-14 lg:w-10 lg:h-10 flex items-center justify-center bg-white border border-gray-200 rounded-full shadow-sm hover:bg-black hover:text-white transition-colors font-bold">−</button>
          </div>
        )}
      </div>

      {/* TOOLTIP SYSTEM */}
      {showTooltip && !isDeleting && (
        <div 
          ref={tooltipRef} // ATTACH REF HERE
          className="absolute top-2 left-1/2 -translate-x-1/2 bg-white border border-gray-100 shadow-2xl rounded-2xl p-2 flex items-center gap-2 animate-in zoom-in-90 duration-200 min-w-[180px] justify-center select-none"
          style={{ zIndex: 2147483643 }}
        >
          <button 
            onClick={(e) => {
              e.stopPropagation();
              setIsEditing(true); 
              setShowTooltip(false); 
            }}
            className="px-4 py-2 bg-black text-white rounded-xl text-sm font-bold shadow-lg active:scale-95 transition-all"
          >
            Edit Note
          </button>
          
          <div className="h-6 w-[1px] bg-gray-200 mx-1" />
          
          <button 
            onClick={(e) => { 
              e.stopPropagation(); 
              setIsDeleting(true); 
              setCountdown(5); 
              setShowTooltip(false); 
            }}
            className="p-2 text-red-500 hover:bg-red-50 rounded-xl transition-colors"
          >
            🗑️
          </button>
        </div>
      )}
    </div>
  );
};