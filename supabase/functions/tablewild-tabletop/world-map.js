export const atlas = [
  { name: 'North America', color: '#ebbb78', coast: '24,98 63,59 119,64 147,42 209,54 255,22 335,34 351,65 308,130 269,118 241,142 217,159 210,187 182,197 186,218 208,244 231,264 216,278 177,246 153,222 132,190 101,167 91,130 49,120 25,137',
    sites: [['Alaska',62,91],['Yukon',123,89],['Prairies',167,119],['Labrador',220,105],['Greenland',291,69],['Pacific Coast',118,149],['Great Lakes',190,159],['Mexico',171,212]] },
  { name: 'South America', color: '#7bcba8', coast: '209,278 233,254 273,264 308,279 334,301 366,317 353,348 328,366 305,423 294,461 269,492 260,443 249,393 228,353 213,319',
    sites: [['Caribbean Rim',250,284],['Amazon',310,326],['Andes',238,331],['Altiplano',271,385],['Patagonia',280,449]] },
  { name: 'Europe', color: '#b5a1ec', coast: '419,130 447,105 477,110 481,76 501,46 527,51 536,76 560,61 595,53 612,80 599,120 577,135 590,164 546,186 518,165 496,185 463,178 446,153 422,159',
    sites: [['Atlantic Isles',441,132],['Iberia',466,159],['Alps',503,141],['North Sea',482,113],['Nordics',511,76],['Baltic',548,104],['Black Sea',553,151]] },
  { name: 'Africa', color: '#e6a6bd', coast: '458,196 491,179 528,193 557,198 583,223 599,262 628,273 601,302 580,321 576,383 550,424 527,399 512,360 490,316 453,303 433,270 437,233',
    sites: [['Atlas',469,218],['Nile Basin',548,220],['Sahel',477,263],['Congo',520,308],['Horn',586,275],['Rift Valley',552,342],['Cape',544,390]] },
  { name: 'Asia', color: '#ed9f91', coast: '603,60 648,53 681,30 750,39 803,23 846,48 910,45 954,74 988,64 978,98 932,108 952,137 939,163 915,158 900,190 864,216 841,232 829,270 851,296 839,315 807,278 775,233 757,257 740,286 716,248 700,211 669,202 644,233 613,243 587,203 579,174 601,153 589,127 612,94',
    sites: [['Urals',626,93],['Ob Basin',696,74],['Lena Basin',789,67],['Pacific Rim',905,97],['Caspian',622,155],['Arabia',620,204],['Silk Road',716,147],['East China',823,161],['Deccan',738,220],['Mekong',816,232]] },
  { name: 'Oceania', color: '#8bc5e4', coast: '802,313 829,316 849,332 875,322 906,333 926,357 893,376 917,392 924,428 903,466 873,478 836,460 805,466 773,447 783,406 801,393 824,378 829,353 799,339',
    sites: [['Sunda Isles',818,332],['New Guinea',883,346],['West Australia',804,432],['Coral Coast',883,408],['South Australia',865,447]] },
];

function cell([, x, y], sites) {
  let polygon = [[0,0], [1000,0], [1000,510], [0,510]];
  for (const [, u, v] of sites) {
    if (u === x && v === y) continue;
    // Clip to the half-plane on this site's side of the perpendicular bisector.
    const side = ([a,b]) => (u-x)*(a-(x+u)/2) + (v-y)*(b-(y+v)/2);
    polygon = polygon.flatMap((a,i,points) => {
      const b = points[(i+1)%points.length];
      const sa = side(a), sb = side(b);
      const vertices = sa <= 0 ? [a] : [];
      if ((sa <= 0) !== (sb <= 0)) {
        const t = sa / (sa-sb);
        vertices.push([a[0]+t*(b[0]-a[0]), a[1]+t*(b[1]-a[1])]);
      }
      return vertices;
    });
  }
  return polygon;
}

function borderOnLand(a,b,coast) {
  // A border can extend into the sea. Only count it if an interval lies inside the coast.
  const [dx,dy] = [b[0]-a[0],b[1]-a[1]];
  const cuts = [0,1];
  for (const [i,c] of coast.entries()) {
    const d = coast[(i+1)%coast.length];
    const [ex,ey] = [d[0]-c[0],d[1]-c[1]];
    const [qx,qy] = [c[0]-a[0],c[1]-a[1]];
    const cross = dx*ey-dy*ex;
    if (Math.abs(cross) < 1e-8) continue;
    const t = (qx*ey-qy*ex)/cross, u = (qx*dy-qy*dx)/cross;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
  }
  cuts.sort((x,y)=>x-y);
  return cuts.slice(1).some((end,i) => {
    if ((end-cuts[i])*Math.hypot(dx,dy) < 1) return false;
    const t = (end+cuts[i])/2, x = a[0]+t*dx, y = a[1]+t*dy;
    return coast.reduce((inside,[u,v],j) => {
      const [p,q] = coast[(j+1)%coast.length];
      return (v > y) !== (q > y) && x < u+(p-u)*(y-v)/(q-v) ? !inside : inside;
    },false);
  });
}

export const territories = atlas.flatMap(({ sites, coast: outline }, continent) => {
  const coast = outline.split(' ').map(pair=>pair.split(',').map(Number));
  return sites.map(site => {
    const [name,x,y] = site;
    const polygon = cell(site,sites);
    const neighbors = sites.filter(([,u,v]) => {
      if (x === u && y === v) return false;
      const side = ([p,q]) => (u-x)*(p-(x+u)/2) + (v-y)*(q-(y+v)/2);
      return polygon.some((a,i) => {
        const b = polygon[(i+1)%polygon.length];
        return Math.abs(side(a)) < 0.001 && Math.abs(side(b)) < 0.001 && borderOnLand(a,b,coast);
      });
    }).map(([neighbor]) => neighbor);
    return { name, x, y, continent, polygon, neighbors };
  });
});

export const crossings = [
  ['Alaska','Pacific Rim'], ['Greenland','Atlantic Isles'], ['Mexico','Caribbean Rim'],
  ['Iberia','Atlas'], ['Black Sea','Nile Basin'], ['Baltic','Urals'], ['Black Sea','Caspian'],
  ['Horn','Arabia'], ['Mekong','Sunda Isles'],
];

export function connected(size, from, to) {
  if (size === 24) return Math.abs(from%6-to%6) + Math.abs(Math.floor(from/6)-Math.floor(to/6)) === 1;
  const a = territories[from], b = territories[to];
  return !!(a && b && (a.neighbors.includes(b.name)
    || crossings.some(([x,y]) => (x === a.name && y === b.name) || (y === a.name && x === b.name))));
}
