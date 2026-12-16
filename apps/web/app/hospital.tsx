export function Hospital() {
  return (
    <svg
      className="hospital"
      aria-hidden="true"
      viewBox="0 0 480 320"
      fill="none"
    >
      <defs>
        <pattern id="grid" width="72" height="36" patternUnits="userSpaceOnUse">
          <path d="M0 0L72 36M72 0L0 36" stroke="#75b8b7" strokeOpacity=".3" />
        </pattern>
        <linearGradient id="front" x2=".2" y2="1">
          <stop stopColor="white" />
          <stop offset="1" stopColor="#cef1ee" />
        </linearGradient>
        <linearGradient id="wall" x2=".1" y2="1">
          <stop stopColor="#b9e4e3" />
          <stop offset="1" stopColor="#78b9bd" />
        </linearGradient>
        <linearGradient id="glass" x2=".6" y2="1">
          <stop stopColor="#458b9a" />
          <stop offset="1" stopColor="#195566" />
        </linearGradient>
        <linearGradient id="leaf" x2="1" y2=".2">
          <stop stopColor="#68c6ae" />
          <stop offset="1" stopColor="#0c827f" />
        </linearGradient>
        <g id="tree">
          <ellipse cy="0" rx="12" ry="5" fill="#3c9696" opacity=".24" />
          <path d="M0 0v-19" stroke="#23686f" strokeWidth="3" />
          <path
            d="M0-46c6 0 11 13 11 25C11-7-11-6-11-21c0-12 5-25 11-25"
            fill="url(#leaf)"
          />
        </g>
        <g id="windows">
          <path d="M0 0h60v13H0z" fill="url(#glass)" />
          <path d="M0 1h60" stroke="#0c555e" strokeWidth="2" />
          <path d="M15 0v14M30 0v14M45 0v14" stroke="white" strokeWidth="3" />
        </g>
      </defs>
      <rect width="480" height="320" fill="url(#grid)" />
      <path
        d="M41 214l88-44m147-24 127-63m-66 119 63 32"
        stroke="#289c97"
        strokeWidth="2.5"
        strokeDasharray="5 5"
      />
      {[
        [41, 214],
        [403, 83],
        [400, 234],
      ].map(([x, y]) => (
        <circle
          key={x}
          cx={x}
          cy={y}
          r="6"
          fill="white"
          stroke="#269895"
          strokeWidth="3"
        />
      ))}
      <path d="M69 205l173-85 166 83-169 87z" fill="#397e84" opacity=".11" />
      <path d="M69 185l340-4v10l-170 86-170-83z" fill="#8acdcc" />
      <path d="M69 185l170 83v9L69 194z" fill="#ace0d9" />
      <path
        d="M69 185l169-85 171 81-170 87z"
        fill="#edfffa"
        stroke="white"
        strokeWidth="2"
      />
      <path d="M93 185l148-74 146 70-148 74z" fill="#b2e6d7" />
      <path d="M190 226l32 16 35-18-32-16z" fill="#d9eceb" />
      <use href="#tree" x="376" y="180" />
      <path d="M150 90l105-52 83 40v114l-105 53-83-42z" fill="url(#wall)" />
      <path d="M150 90l83 41v114l-83-42z" fill="url(#front)" />
      <path d="M145 86l110-55 88 44-110 55z" fill="white" />
      <path d="M145 86l88 44 110-55v8l-110 55-88-44z" fill="#138582" />
      <path d="M233 130l110-55v8l-110 55z" fill="#0b656b" />
      <path d="M162 86l93-46 71 35-93 47z" fill="#d5eeee" />
      <path d="M162 86l93-46 71 35-5 3-66-33-88 44z" fill="#9ed6d4" />
      <g transform="matrix(1 .5 0 1 161 115)">
        <path d="M25 0h11v11h11v11H36v11H25V22H14V11h11z" fill="#088880" />
        <use href="#windows" y="42" />
        <use href="#windows" y="63" />
        <path d="M14 111V83h32v28" fill="url(#glass)" />
        <path d="M30 83v28" stroke="#94c9cd" strokeWidth="2" />
        <path d="M0 111h60" stroke="#9dc9c9" strokeWidth="4" />
      </g>
      <g transform="matrix(1 -.5 0 1 246 144)">
        {[0, 19, 38, 57, 76].map((y) => (
          <g key={y} transform={"translate(0 " + y + ")"}>
            <rect width="79" height="11" fill="url(#glass)" />
            <path
              d="M16 0v11m15 0V0m16 0v11m16 0V0"
              stroke="#9bcad0"
              strokeWidth="3"
            />
          </g>
        ))}
      </g>
      <path d="M163 196l47 23-19 10-47-23z" fill="white" />
      <path d="M144 206l47 23 19-10v5l-19 10-47-23z" fill="#239896" />
      <path d="M149 212v12m39 8v11" stroke="#90c3bf" strokeWidth="3" />
      <use href="#tree" x="133" y="193" />
      <use
        href="#tree"
        x="113"
        y="182"
        transform="translate(18 36) scale(.8)"
      />
      <use href="#tree" x="351" y="198" />
      <use href="#tree" x="307" y="221" />
      <use href="#tree" x="266" y="241" />
    </svg>
  );
}
