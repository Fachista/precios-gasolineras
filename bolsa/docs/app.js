import{initializeApp}from'https://www.gstatic.com/firebasejs/12.4.0/firebase-app.js';
import{getAuth,onAuthStateChanged,signInWithEmailAndPassword,sendPasswordResetEmail,signOut}from'https://www.gstatic.com/firebasejs/12.4.0/firebase-auth.js';
import{getDatabase,ref,get}from'https://www.gstatic.com/firebasejs/12.4.0/firebase-database.js';

// Estos datos no son secretos: quien protege es la base, que solo deja leer al administrador.
const fb=initializeApp({apiKey:'AIzaSyBGYu7TKbbsdDOZolaTcOYP3V9bcs9AEgU',authDomain:'precios-gasolineras-dceae.firebaseapp.com',
 databaseURL:'https://precios-gasolineras-dceae-default-rtdb.europe-west1.firebasedatabase.app',projectId:'precios-gasolineras-dceae',appId:'1:60155760490:web:7367bb4dea82622f7b1f13'});
const auth=getAuth(fb);auth.languageCode='es';
const $=id=>document.getElementById(id),m=$('m'),form=$('entrar'),msg=$('msg'),salir=$('salir');
const DIAS=30;let cargado=0;

function pantalla(dentro){form.hidden=dentro;m.hidden=!dentro;salir.hidden=!dentro;if(!dentro)m.replaceChildren()}
async function abrir(){
 m.textContent='Cargando…';
 try{const v=(await get(ref(getDatabase(fb),'bolsa/datos'))).val();if(!v)throw Error('vacío');pintar(JSON.parse(v));cargado=Date.now()}
 catch(e){if(/permission/i.test(e.message)){await signOut(auth);msg.textContent='Esta cuenta no tiene permiso.'}
  else m.textContent='No se han podido cargar los datos. Prueba otra vez en un rato.'}}
onAuthStateChanged(auth,async u=>{
 // Pasados 30 días hay que volver a poner la contraseña.
 if(u&&Date.now()-new Date(u.metadata.lastSignInTime)>DIAS*864e5){await signOut(auth);return}
 pantalla(!!u);if(u){msg.textContent='';abrir()}});
form.addEventListener('submit',async e=>{e.preventDefault();const b=$('si');b.disabled=true;msg.textContent='';
 try{await signInWithEmailAndPassword(auth,$('correo').value.trim(),$('clave').value)}
 catch(x){msg.textContent=x.code==='auth/too-many-requests'?'Demasiados intentos. Espera un rato.':x.code==='auth/network-request-failed'?'No hay conexión.':'El correo o la contraseña no son correctos.'}
 $('clave').value='';b.disabled=false});
$('olvido').addEventListener('click',async()=>{const c=$('correo');if(!c.value.trim()||!c.checkValidity()){msg.textContent='Escribe tu correo primero.';c.focus();return}
 try{await sendPasswordResetEmail(auth,c.value.trim())}catch(x){if(x.code==='auth/network-request-failed'){msg.textContent='No hay conexión.';return}}
 msg.textContent='Si la cuenta existe, te llegará un correo para cambiarla.'});
salir.addEventListener('click',()=>signOut(auth));
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&auth.currentUser&&cargado&&Date.now()-cargado>18e5)abrir()});
navigator.serviceWorker?.register('/sw.js').catch(()=>{});

export function pintar(D){
const ahora=new Date();m.replaceChildren();
const el=(t,c,...h)=>{const e=document.createElement(t);if(c)e.className=c;e.append(...h.filter(x=>x!=null));return e};
const P={banco:'M3 21h18M5 21V10M10 21V10M14 21V10M19 21V10M3 10l9-6 9 6z',carro:'M3 4h2l2.5 11h10L20 7H6M9 20h.01M17 20h.01',
personas:'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7M2.5 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 4.500a3.500 3.500 0 010 6M18 14.500c2.200.8 3.500 2.700 3.500 5.500',
grafica:'M4 20h16M7 16v-4M12 16V6M17 16v-7',sube:'M12 20V5M5 12l7-7 7 7',baja:'M12 4v15M5 12l7 7 7-7'};
function ico(n,t=26){const s=document.createElementNS('http://www.w3.org/2000/svg','svg');
 for(const[k,v]of Object.entries({viewBox:'0 0 24 24',width:t,height:t,fill:'none',stroke:'currentColor','stroke-width':2.2,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))s.setAttribute(k,v);
 const p=document.createElementNS(s.namespaceURI,'path');p.setAttribute('d',P[n]);s.append(p);return s}
const f=(d,o)=>new Intl.DateTimeFormat('es-ES',o).format(d);
const hora=d=>f(d,{hour:'2-digit',minute:'2-digit'});
const dia0=d=>new Date(d.getFullYear(),d.getMonth(),d.getDate());
const faltan=d=>Math.round((dia0(d)-dia0(ahora))/864e5);
const May=s=>s[0].toUpperCase()+s.slice(1);
const cual=d=>{const n=faltan(d);return n===0?'Hoy':n===1?'Mañana':May(f(d,{weekday:'long',day:'numeric',month:'long'}))};
const corta=d=>{const n=faltan(d);return n===0?'Hoy':n===1?'Mañana':May(f(d,{weekday:'short',day:'numeric',month:'short'}))};
const espera=d=>{const n=faltan(d);if(n>1)return`Faltan ${n} días`;const min=Math.max(1,Math.round((d-ahora)/6e4));return min<60?`Faltan ${min} min`:`Faltan ${Math.round(min/60)} h`};
const num=(x,n=0)=>new Intl.NumberFormat('es-ES',{minimumFractionDigits:n,maximumFractionDigits:n,useGrouping:'always'}).format(x);
const lados=e=>el('div','dos',el('div','lado s',el('b','',ico('sube'),'Puede subir'),e.sube),el('div','lado b',el('b','',ico('baja'),'Puede bajar'),e.baja));
const duda=e=>e.claro?null:el('p','nota','Con este dato, la bolsa reacciona a veces al revés.');
const E=D.eventos.map(e=>({...e,d:new Date(e.cuando)}));
const prox=E.filter(e=>e.d>ahora&&faltan(e.d)<=60),fuerte=prox.find(e=>e.nivel===3)||prox[0];
if(ahora-new Date(D.generado)>1.3e8)m.append(el('p','aviso',`Previsiones y bolsa sin actualizar desde el ${f(new Date(D.generado),{day:'numeric',month:'long'})}.`));
if(fuerte){m.append(el('section','hero',el('div','cuando',el('span','',`${cual(fuerte.d)}, ${hora(fuerte.d)}`),el('span','',espera(fuerte.d))),el('h1','',fuerte.nombre),el('p','',fuerte.que)),lados(fuerte));
 const n=duda(fuerte);if(n)m.append(n)}
const resto=prox.filter(e=>e!==fuerte);
if(resto.length){const l=el('div','lista');for(const e of resto){const x=el('details','',el('summary','',ico(e.icono),el('span','nom',e.nombre),el('span','fecha',`${corta(e.d)}, ${hora(e.d)}`)),el('div','dentro',el('p','',e.que),lados(e),duda(e)));l.append(x)}
 m.append(el('h2','','Lo siguiente'),l)}
const ya=E.filter(e=>e.d<=ahora&&e.dia!=null).reverse().slice(0,4);
if(ya.length){const l=el('div','lista');for(const e of ya){const v=el('strong','',`${e.dia>0?'+':e.dia<0?'−':''}${num(Math.abs(e.dia),1)} %`);v.style.color=e.dia<0?'var(--baja)':'var(--sube)';
 l.append(el('div','fila',ico(e.icono),el('span','nom',e.nombre),el('span','fecha',corta(e.d)),v))}
 m.append(el('h2','','Cómo cerró la bolsa ese día'),l)}
if(D.sp){const s=D.sp.serie,a=Math.min(...s),z=Math.max(...s),g=document.createElementNS('http://www.w3.org/2000/svg','svg');
 g.setAttribute('viewBox','0 0 600 110');g.setAttribute('preserveAspectRatio','none');g.setAttribute('role','img');g.setAttribute('aria-label','S&P 500 en los últimos tres meses');
 const p=document.createElementNS(g.namespaceURI,'polyline');p.setAttribute('points',s.map((v,i)=>`${i/(s.length-1)*600},${104-(v-a)/((z-a)||1)*98}`).join(' '));
 for(const[k,v]of Object.entries({fill:'none',stroke:'currentColor','stroke-width':2.5,'vector-effect':'non-scaling-stroke','stroke-linejoin':'round'}))p.setAttribute(k,v);g.append(p);
 m.append(el('h2','','S&P 500, últimos 3 meses'),el('div','sp',el('div','arriba',el('strong','',num(D.sp.precio)),el('span','',D.sp.caida>-0.1?'En su máximo del año':`${num(Math.abs(D.sp.caida),1)} % por debajo de su máximo del año`)),g))}
}
