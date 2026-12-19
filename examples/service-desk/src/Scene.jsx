import React from 'react'

function Wheel({ x }) {
  return <g transform={'translate(' + x + ' 168)'}>
    <circle r="73" fill="none" stroke="#112a26" strokeWidth="10" />
    <circle r="69.8" fill="none" stroke="#ffe1a8" strokeWidth="2.6"/>
    <circle r="66" fill="none" stroke="#203931" strokeWidth="3.9"/>
    <g stroke="#314e3c" strokeWidth="0.85" opacity=".85">
      {Array.from({ length: 28 }, (_, i) =>
        <line key={i} x1="0" y1="-66" x2={i % 2 ? 5 : -5} y2="3" transform={'rotate(' + i * 360 / 28 + ')'} />)}
    </g>
    <circle r="15" stroke="#1c4037" strokeWidth="1.5" fill="#b6c1ac"/>
    <circle r="11" stroke="#355349" strokeWidth="3.5" strokeDasharray="1.5 2" fill="none" />
    <circle r="5" fill="#142f28"/>
    <path d="M-51-54 A74 74 0 0 1 -21 -71" fill="none" stroke="#496257" strokeWidth="2"/>
    <path d="M5-64v7" stroke="#18342b" strokeWidth="2" />
  </g>
}

function Bicycle() {
  return <g transform="translate(122 -1) rotate(-4 226 163)" fill="none" strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="209" cy="246" rx="192" ry="5.3" fill="#215347" opacity=".48" />
    <Wheel x={88}/><Wheel x={316}/>
    <g stroke="#112f2b">
      <path d="M153 90 137 43 M288 73 277 36 305 31" strokeWidth="8"/>
      <path d="M276 48 285 47" strokeWidth="3"/>
      <path d="M303 32 C342 29 351 43 338 57Q334 63 319 61" strokeWidth="8"/>
      <path d="M329 38 334 28 343 32 348 52" strokeWidth="5"/>
      <path d="M336 38 Q313 36 312 69 Q311 88 290 90" strokeWidth="1.8"/>
      <path d="M330 33 Q298 39 302 58T290 92" strokeWidth="1.5"/>
      <path d="M110 35 Q123 32 139 35 L165 35 Q178 36 172 40 C146 42 140 48 125 46 Q109 45 110 35" fill="#102922" strokeWidth="3"/>
      <path d="M112 35 Q126 35 141 37" stroke="#567567" strokeWidth="2" />
      <path d="m121 46 1 6 11 2 2-8" strokeWidth="3"/>
      <path d="M180 173 201 142 M197 142h16" strokeWidth="5" />
      <path d="M89 169 154 79 183 174 88 169" strokeWidth="8"/>
      <path d="M151 77 285 58 294 85 183 173 150 76" strokeWidth="12"/>
      <path d="M292 87 307 153 316 168" strokeWidth="9"/>
    </g>
    <g stroke="#ff692d">
      <path d="M89 169 154 79 183 174 88 169" strokeWidth="5.5"/>
      <path d="M152 77 285 58 294 85 183 173 150 76" strokeWidth="9.5"/>
      <path d="M292 83 308 153 316 168" strokeWidth="6.7"/>
    </g>
    <path d="M154 74 282 56 M202 156 289 86 M155 88l23 69" stroke="#ffb471" strokeWidth="2"/>
    <path d="m157 80 16 51 36-58Z" stroke="#284338" strokeWidth="4" fill="#193e35"/>
    <path d="m169 85 30-4" stroke="#789b79" strokeWidth="2"/>
    <path d="M200 82l-3 7" stroke="#e8f2c3" strokeWidth="2"/>
    <path d="m237 121-11-15-8 6-6-6-3 3 5 7-7 6 10 14z" fill="#f9efcb" stroke="#193e35" strokeWidth="2"/>
    <path d="m212 119 9 11" stroke="#fc7537" strokeWidth="4" />
    <text transform="translate(228 139) rotate(-38)" fill="#142e26" fontFamily="Arial" fontSize="8.7" fontWeight="900" letterSpacing="1.1">RIMLINE</text>
    <path d="M287 62 293 81" stroke="#ffe4be" strokeWidth="3" />
    <path d="M281 55 290 52 M290 89l9-3" stroke="#122f28" strokeWidth="4" />
    <path d="M307 134l-8 2 M309 141l-8 2" stroke="#16372d" strokeWidth="3"/>
    <circle cx="88" cy="168" r="12" fill="#1e3d32" stroke="#19352e" strokeDasharray="2 2" strokeWidth="4"/>
    <circle cx="88" cy="168" r="7" stroke="#769284" strokeWidth="2"/>
    <circle cx="88" cy="168" r="3.8" fill="#152d26"/>
    <path d="M87 155 183 152 A21 21 0 1 1 183 195 L95 194Q88 189 92 180L82 178Q76 173 77 166Q77 157 87 155Z" stroke="#14352c" strokeWidth="2.4"/>
    <path d="m89 169 6 14-1 7" stroke="#0d2820" strokeWidth="6" />
    <circle cx="183" cy="173.5" r="20" fill="#2f5145" stroke="#15372f" strokeWidth="4"/>
    <circle cx="183" cy="173.5" r="14.5" stroke="#143128" strokeWidth="6" strokeDasharray="8 10"/>
    <path d="m183 173-19 31 M153 205h20" stroke="#122e27" strokeWidth="6"/>
    <circle cx="183" cy="173" r="3" fill="#fc9863"/>
    <circle cx="316" cy="168" r="3" fill="#26483d"/>
  </g>
}

export default function Scene() {
  return <svg className="scene" aria-hidden="true" viewBox="0 0 570 270" preserveAspectRatio="xMidYMid meet">
    <defs>
      <linearGradient id="rimsky"><stop stopColor="#123e34"/><stop offset="1" stopColor="#245847"/></linearGradient>
      <linearGradient id="rimfade"><stop stopColor="#123e34"/><stop offset="1" stopColor="#123e34" stopOpacity="0"/></linearGradient>
      <pattern id="rimdots" width="5" height="5" patternUnits="userSpaceOnUse">
        <circle cx="1" cy="1" r=".85" fill="#123e34" />
      </pattern>
    </defs>
    <rect width="570" height="270" fill="url(#rimsky)"/>
    <circle cx="419" cy="114" r="103" fill="#eff89a"/>
    <path d="M20 198 225 62 297 95 369 127 478 63 525 73 570 33V270H0" fill="#679a78"/>
    <path d="m27 110 100-31 160 70 103-14 41 21L570 74V270H0" fill="#9bc394" />
    <path d="M82 101 170 74 321 170 449 148 570 91V270H0" fill="url(#rimdots)" opacity=".28"/>
    <path d="M0 224 180 137 315 193 570 120V270H0Z" fill="#bed88f"/>
    <path d="M0 259 570 202V270H0Z" fill="#dfebac" />
    <path d="M113 270 570 228M519 249l39-4M55 240l80-9" stroke="#fff5d7" strokeWidth="3" />
    <rect width="181" height="270" fill="url(#rimfade)" />
    <g stroke="#fbffcc" strokeWidth="2.4" fill="none" strokeLinecap="round">
      <path d="M161 54h44 M194 43h50 M9 177h63 M49 163h56 M89 177h12" opacity=".7"/>
      <path d="M466 22q7-1 10 4 4-7 11-7m6 15q4-1 8 3 3-6 9-6"/>
    </g>
    <Bicycle/>
  </svg>
}
