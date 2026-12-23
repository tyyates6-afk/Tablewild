export const supplies = {
  timber: {label:'Lumber',terrain:'Forest',icon:'♠'},
  brick: {label:'Brick',terrain:'Hills',icon:'▦'},
  wool: {label:'Wool',terrain:'Pasture',icon:'♧'},
  grain: {label:'Grain',terrain:'Fields',icon:'≋'},
  stone: {label:'Ore',terrain:'Mountains',icon:'▲'},
  desert: {label:'Desert',terrain:'Desert',icon:'◈'},
};
export const supplyKeys = Object.keys(supplies).filter(k=>k!=='desert');
export const costs = {
  route:{timber:1,brick:1}, camp:{timber:1,brick:1,wool:1,grain:1},
  lodge:{stone:3,grain:2}, plan:{stone:1,grain:1,wool:1}
};
export const plans = {
  knight:{name:'Knight',effect:'Move the robber and steal a resource.'},
  survey:{name:'Road Building',effect:'Build up to two legal roads for free.'},
  stores:{name:'Year of Plenty',effect:'Take two available resources of your choice.'},
  monopoly:{name:'Monopoly',effect:'Collect one selected resource from all opponents.'},
  archive:{name:'Victory Point',effect:'One hidden point.'},
};
export const goal=10, fogLimit=7, tradeLimit=95, depotRate=4;
export const pieceLimits={route:15,camp:5,lodge:4};
export const planCounts={knight:14,survey:2,stores:2,monopoly:2,archive:5};
const corners=[[0,-2],[1,-1],[1,1],[0,2],[-1,1],[-1,-1]];
const neighbors=[[1,0],[0,1],[-1,1],[-1,0],[0,-1],[1,-1]];
const key=(x,y)=>x+','+y;
const adjacent=(a,b)=>neighbors.some(([q,r])=>b.q===a.q+q&&b.r===a.r+r);
function safeRed(pool,placed=[]){
  if(placed.length===4)return placed;
  for(let i=0;i<pool.length;i++){
    const t=pool[i],r=safeRed(pool.slice(i+1).filter(n=>!adjacent(t,n)),[...placed,t]);
    if(r)return r;
  }
}
export function createIsland(shuffle){
  const spots=[];
  for(let q=-2;q<=2;q++)for(let r=-2;r<=2;r++)if(Math.abs(q+r)<=2)spots.push({q,r});
  const terrain=shuffle(['timber','timber','timber','timber','wool','wool','wool','wool','grain','grain','grain','grain','brick','brick','brick','stone','stone','stone','desert']);
  const red=safeRed(shuffle(spots.filter((_,i)=>terrain[i]!=='desert')));
  const reds=shuffle([6,6,8,8]), nums=shuffle([2,3,3,4,4,5,5,9,9,10,10,11,11,12]);
  const vertices={},edges={},tiles={};
  spots.forEach(({q,r},i)=>{
    const id='t'+(i+1),x=q*2+r,y=r*3,supply=terrain[i];
    const tile={id,q,r,x,y,supply,number:supply==='desert'?null:red.includes(spots[i])?reds.pop():nums.pop(),vertices:corners.map(([dx,dy])=>key(x+dx,y+dy))};
    tiles[id]=tile;tile.vertices.forEach((a,j)=>{
      const [vx,vy]=a.split(',').map(Number);
      (vertices[a]??={id:a,x:vx,y:vy,tiles:[],edges:[]}).tiles.push(id);
      const b=tile.vertices[(j+1)%6],edge=[a,b].sort().join('/');
      (edges[edge]??={id:edge,a,b,tiles:[]}).tiles.push(id);
    });
  });
  for(const edge of Object.values(edges)){vertices[edge.a].edges.push(edge.id);vertices[edge.b].edges.push(edge.id);}
  const angle=e=>Math.atan2(vertices[e.a].y+vertices[e.b].y,(vertices[e.a].x+vertices[e.b].x)*Math.sqrt(3));
  const coast=Object.values(edges).filter(e=>e.tiles.length===1).sort((a,b)=>angle(a)-angle(b));
  const kinds=shuffle(['generic','generic','generic','generic',...supplyKeys]),ports={};
  for(let i=0;i<9;i++){
    const edge=coast[Math.floor(i*coast.length/9)];ports[edge.a]=ports[edge.b]=kinds[i];
  }
  return {tiles,edges,vertices,ports};
}
