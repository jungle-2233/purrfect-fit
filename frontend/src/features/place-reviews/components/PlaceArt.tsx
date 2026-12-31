export function PlaceArt({ hotel }: { hotel: boolean }) {
  return <svg viewBox="0 0 360 170" className="w-full rounded-2xl" aria-hidden="true">
    <rect width="360" height="170" fill={hotel ? "#535376" : "#f6ceae"} />
    {hotel ? <>
      <path d="M78 19a27 27 0 1 0 21 41A30 30 0 0 1 78 19" fill="#ffe5ae"/>
      <path d="M256 170V79a41 41 0 0 1 82 0v91" fill="#777ba9"/>
      <path d="M296 41v120m-40-71h82" stroke="#535376" strokeWidth="5"/>
      <path d="M0 132q93-32 181-3t179-6v47H0" fill="#9ba4ca"/>
    </> : <>
      <circle cx="180" cy="120" r="104" fill="#ffdfbf"/>
      {[27,51,72,297,319,337].map((x,i)=><circle key={x} cx={x} cy={118-(i%3)*33} r={9+i*2} fill="#fff" opacity=".55"/>)}
      <path d="M0 143Q80 103 190 138T360 123V170H0" fill="#d99270"/>
    </>}
    <path d="M108 156Q86 136 112 98Q90 47 122 42Q146 12 166 31Q198 10 215 42Q250 31 248 84Q275 125 247 157" fill="#fff8ed"/>
    <g fill="#d89359"><path d="M137 48Q96 30 91 85T128 96Z"/><path d="M222 48Q261 30 268 85T231 96Z"/></g>
    <ellipse cx="180" cy="85" rx="62" ry="54" fill="#fffaf4"/>
    <g fill="#4a2f27">
      {hotel ? <path d="M145 82q8 10 16 0m38 0q8 10 16 0" stroke="#4a2f27" strokeWidth="4" fill="none" strokeLinecap="round"/> :
        <><circle cx="153" cy="80" r="6"/><circle cx="207" cy="80" r="6"/></>}
      <path d="M170 94q10-6 20 0q-2 10-10 10t-10-10"/>
      <path d="M165 106q7 10 15-2q8 12 15 2" fill="none" stroke="#4a2f27" strokeWidth="3" strokeLinecap="round"/>
    </g>
    <g fill="#ffccba"><ellipse cx="142" cy="96" rx="9" ry="5"/><ellipse cx="218" cy="96" rx="9" ry="5"/></g>
    {hotel ? <path d="M44 170Q44 112 185 131T317 170" fill="#bec7e4"/> :
      <path d="M179 137Q146 111 150 147Q152 161 179 144Q209 161 210 144Q214 113 179 137" fill="#b04f39"/>}
    {[42,111,228,275,314].map((x,i)=><path key={x} transform={`translate(${x} ${[67,20,19,43,26][i]})`} d="M0-10Q1 0 8 0Q1 1 0 10Q-1 1-8 0Q-1-1 0-10" fill="white"/>)}
  </svg>;
}
