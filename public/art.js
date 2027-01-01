// Original ticket illustrations. No remote images or fonts.
const ink='#24284a',coral='#f45642',cream='#fff9e9',yellow='#ffcf52',mint='#59c5a1',blue='#7798fa',pink='#ff9bb2'
const star=(x,y,r,c=yellow)=>`<path transform="translate(${x} ${y}) scale(${r/10})" fill="${c}" stroke-width="2" d="M0-12Q1-2 10 0 1 2 0 12-2 2-10 0-1-2 0-12Z"/>`
const hearts=(x,y,r,c=coral)=>`<path transform="translate(${x} ${y}) scale(${r/25})" fill="${c}" d="M0 22C-47-5-17-33 0-13 17-33 47-5 0 22Z"/>`
function svg(w,h,size,body,sw=3){return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size*h/w}" viewBox="0 0 ${w} ${h}" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`}
const head=(rabbit=true)=>`
  ${rabbit?`<path fill="#fffdf6" d="M-46 2Q-47-16-25-27C-48-84-13-88-8-33L5-33C14-89 47-79 24-25Q44-15 44 5C48 43-52 47-46 2Z"/><path stroke="#ffa4a5" stroke-width="6" d="M-23-56L-18-38M23-56L16-38"/>`:
  `<path fill="${yellow}" d="M-46 3Q-48-4-41-18L-38-45Q-37-52-13-31Q0-35 12-31Q35-51 37-45L41-19Q49-4 46 7C42 44-49 46-46 3Z"/><path d="M-10-29L-8-22M0-30V-20M10-29L8-22M-45-7L-37-4M45-7L37-4M-46 1L-39 4M45 1L38 4" stroke="#e98b32" stroke-width="4.5"/>`}
  <g fill="#ff9c96" stroke="none"><ellipse cx="-24" cy="9" rx="9" ry="5"/><ellipse cx="24" cy="9" rx="9" ry="5"/></g>
  ${rabbit?`<g fill="${ink}" stroke="none"><ellipse cx="-16" cy="-1" rx="3.5" ry="6"/><ellipse cx="16" cy="-1" rx="3.5" ry="6"/></g><path d="M-6 5Q0 15 6 5Z" fill="${coral}"/>`:
  `<path d="M-21 0Q-15-8-10 0M10 0Q15-8 21 0M-7 4Q-4 10 0 4Q4 10 7 4"/><path fill="${ink}" d="M-2 2H2L0 4Z"/>`}`
export function face(side,size=44){return svg(110,114,size,`<g transform="translate(55 ${side?63:76}) rotate(${side?8:-8})">${head(!side)}</g>`,4)}
export function booth(){return svg(490,288,490,`
 <path fill="#ffe997" stroke="none" d="M70 264C-10 213 57 73 139 87C191-19 333-18 369 78C467 61 508 199 424 261Z"/>
 <g stroke-width="2.3"><path fill="${cream}" d="M20 127Q13 111 33 109Q38 85 59 93Q73 96 73 107Q96 104 95 126Z"/><path fill="${cream}" d="M367 59Q364 46 382 44C384 16 420 13 428 43Q448 38 450 59Z"/>
 <path d="M8 253C57 259 36 163 79 164S116 248 174 248M10 241C42 246 30 151 79 151S123 238 176 238M39 228V257M56 187V257M80 165V258M104 182V250M414 252L451 134L479 252M419 228H473M424 203H469M431 177H462"/>
 <g transform="translate(418 146) rotate(-8)"><circle r="57" fill="${cream}" stroke-width="5"/>${Array.from({length:8},(_,i)=>`<g transform="rotate(${45*i})"><path d="M0 0V-57"/><g transform="translate(0 -57) rotate(${8-45*i})"><rect x="-10" y="-5" width="20" height="16" rx="6" fill="${[coral,mint,blue,pink][i%4]}"/><path d="M-6 1H6" stroke="white"/></g></g>`).join('')}<circle r="10" fill="${coral}"/></g>
 <path d="M388 249L418 146L446 249" stroke-width="5"/></g>
 <g stroke-width="4"><path fill="${mint}" d="M119 253L133 180L107 152Q100 137 120 130L175 174L213 152L267 247Z"/>
 <path fill="${blue}" d="M231 242L265 171L329 153L376 125L391 150L355 188L380 253Z"/>
 <g transform="translate(177 131) rotate(-12) scale(1.55)">${head(true)}</g>
 <g transform="translate(304 125) rotate(13) scale(1.55)">${head(false)}</g>
 <g transform="translate(245 226) rotate(-6)">
 <path d="M-146-28H146V-5Q123 2 146 14V39H-146V14Q-122 5-146-5Z" fill="${coral}"/>
 <path d="M-105-25V36M105-25V36" stroke-dasharray="4 8" stroke-width="3"/>
 <path d="M-91 6H-72M72 6H91" stroke="${cream}"/>
 <text x="0" y="15" font-family="Arial Black,Arial,sans-serif" font-size="26" font-weight="1000" fill="${cream}" stroke="${cream}" stroke-width="1" letter-spacing="1.5" text-anchor="middle">ADMIT 2</text>
 <ellipse cx="-78" cy="-30" rx="19" ry="14" fill="#fffef8"/><ellipse cx="80" cy="-30" rx="19" ry="14" fill="${yellow}"/></g>
 <path fill="#fffef8" d="M97 157Q83 145 103 132Q100 106 119 113Q126 116 131 138Q130 161 109 163Z"/>
 <path fill="${yellow}" d="M360 139Q365 97 381 110L384 121Q400 117 399 135Q393 156 370 155Z"/>
 </g>
 ${hearts(246,54,25)}${star(83,62,14)}${star(380,86,13,cream)}${star(55,205,13,cream)}${star(442,223,17)}${star(194,48,8,cream)}
 <path d="M95 104L85 96M104 96L100 81M72 111L82 115M371 166L384 163M372 175L381 179M273 36L281 21M283 46L299 40"/>
 <g stroke="none" fill="${coral}"><circle cx="59" cy="30" r="5"/><circle cx="400" cy="193" r="5"/><path d="M322 19L342 14L333 33Z"/></g>
`,3)}
const pictures=[
`<g transform="rotate(14 50 50)"><rect fill="#fffefa" x="18" y="21" width="57" height="66" rx="6"/><path stroke="${coral}" d="M27 68Q37 44 46 60T66 57M27 77L50 76"/><path d="M26 31H45M26 39H33"/></g>
<g transform="rotate(35 66 48)"><path fill="${yellow}" d="M54 16H75V69L64 86L54 69Z"/><rect x="54" y="9" width="21" height="16" rx="4" fill="${coral}"/><path d="M55 34H74M64 35V68M55 68H74M61 80H67"/></g>${star(22,18,9)}`,
`<g transform="rotate(-10 50 50)"><rect width="64" height="74" x="19" y="13" rx="5" fill="#fffefa"/><rect x="25" y="20" width="52" height="51" rx="4" fill="${pink}"/><path fill="${yellow}" d="M32 52Q32 24 41 35C62 28 69 14 70 48C82 72 29 82 32 52Z"/><path d="M40 49L44 45M59 42L65 47M47 55Q47 64 58 55"/><path d="M35 79H55"/></g>${star(86,24,11)}`,
`<rect fill="${cream}" x="14" y="31" width="72" height="49" rx="6"/><path d="M50 38V78M14 72H86"/><path fill="${mint}" d="M18 18H82L92 37Q86 54 71 39Q62 54 50 39Q38 54 29 39Q17 54 8 37Z"/><path d="M32 18L29 39Q38 54 50 39V18ZM68 18L71 39Q86 54 92 37L82 18Z" fill="${cream}"/>${hearts(32,59,10)}${star(67,59,9)}<path d="M9 81H91" stroke-width="6"/>`,
`<path fill="#fffefa" d="M48 11H91V44H48Z"/><path stroke="${blue}" d="M58 38V22H80V38"/><path fill="#fff" d="M47 43H92L84 77H57Z"/><path d="M55 46L83 74M90 48L61 76M73 46L86 60M72 46L55 62" stroke-width="2"/><path stroke="${coral}" stroke-width="5" d="M46 42H93"/><g transform="rotate(-26 36 60)"><circle cx="36" cy="60" r="27" fill="#ff9246"/><path d="M10 60H62M36 33V87M17 42Q37 60 18 79M54 40Q36 60 55 79"/></g><path d="M18 19L26 26M11 27L18 30"/>`,
`<path d="M18 21H55L65 32H83V82H18Z" fill="${yellow}"/><path fill="${cream}" d="M25 12H72V65H25Z"/><path d="M33 23H60M33 30H52M33 37H62"/><path fill="${blue}" d="M10 43H76L84 84H18Z"/><circle cx="61" cy="49" r="23" fill="${mint}"/><circle cx="61" cy="49" r="17" fill="#fffefa"/><path stroke-width="10" d="M76 67L90 84"/>${hearts(61,49,10)}`,
`<g transform="rotate(32 49 48)"><path fill="${yellow}" d="M34 32H50V84Q42 93 34 84Z"/><rect fill="${coral}" x="15" y="18" width="55" height="28" rx="4"/><rect fill="${yellow}" x="9" y="14" width="12" height="36" rx="4"/><rect fill="${yellow}" x="62" y="14" width="12" height="36" rx="4"/>${hearts(42,32,10,cream)}</g><path d="M46 86V79Q46 73 52 73H80Q86 73 86 80V86Z" fill="${mint}"/><path d="M40 87H92M83 43L90 36M85 53H94M78 34L80 25"/>`,
`<g transform="rotate(-8 50 50)"><rect x="11" y="20" width="78" height="62" rx="14" fill="${pink}"/><path fill="${cream}" d="M19 58a31 31 0 0 1 62 0z"/><path d="M50 28v6m22 3-5 5m-39-5 5 5M50 57 61 37"/><circle cx="50" cy="57" r="6" fill="${yellow}"/><path d="M24 72h14m24 0h14"/>${hearts(50,71,7)}</g>${star(82,16,9)}`,
`<g transform="rotate(-7 52 48)"><path d="M19 19h44q10 0 10 10v21q0 10-10 10H35L21 73V60q-12 0-12-10V29q0-10 10-10Z" fill="${yellow}"/><path d="M21 33h39M21 44h14"/><path d="M47 42h36q9 0 9 10v17q0 9-10 9v12L68 78H47q-10 0-10-10V52q0-10 10-10Z" fill="${cream}"/>${hearts(64,60,13)}</g>${star(84,23,9,mint)}`,
`<g transform="rotate(9 50 53)"><path d="M46 15h8v12h-8z" fill="${cream}"/><rect x="39" y="7" width="22" height="10" rx="3" fill="${coral}"/><path d="m70 28 9-9 8 8-9 9" fill="${yellow}"/><circle cx="50" cy="57" r="35" fill="${mint}"/><circle cx="50" cy="57" r="27" fill="${cream}"/><path d="M50 35v4m22 18h-4M50 79v-4M28 57h4M38 48l12 9 10-16"/><circle cx="50" cy="57" r="4" fill="${coral}"/></g>${star(15,22,9)}`
]
export const art=(i,size=80)=>svg(100,100,size,pictures[i]||pictures[0],3)
