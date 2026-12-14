const toast=document.getElementById('toast');let toastTimer;
function notify(message){toast.textContent=message;toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),2300)}
document.querySelectorAll('[data-section]').forEach(button=>button.addEventListener('click',()=>{const section=button.dataset.section;document.querySelectorAll('.bottom-nav button').forEach(b=>b.classList.toggle('active',b.dataset.section===section));notify(section==='Inicio'?'Estás en el inicio':`Módulo «${section}»: pendiente de desarrollo`)}));
document.getElementById('themeBtn').addEventListener('click',()=>{document.body.classList.toggle('light');notify(document.body.classList.contains('light')?'Modo claro':'Modo oscuro')});
if('serviceWorker' in navigator && location.protocol.startsWith('http')){window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));}
