(() => {
  'use strict';
  const launcher=document.getElementById('apGuestSupportFab'), panel=document.getElementById('apGuestFaq');
  const catalog=document.getElementById('apPublicCatalog'), login=document.getElementById('loginSection');
  if(!launcher||!panel||!catalog||!login)return;
  const input=panel.querySelector('input'), send=panel.querySelector('[data-faq-send]');
  const output=panel.querySelector('[data-faq-message]'), list=panel.querySelector('[data-faq-list]');
  const showOrders=panel.querySelector('[data-faq-orders]');
  // Public help never starts an account or reads order details.
  const answers={
    1:['Comprar sin cuenta','Elige un producto disponible, toca Agregar y abre el carrito. Selecciona Continuar con mi pedido para revisar la entrega y el pago antes de confirmar.'],
    2:['Formas de pago','La app te muestra las opciones según la entrega. En Cartago puedes elegir contraentrega cuando esté disponible. Si eliges transferencia, reserva primero el pedido y adjunta tu comprobante desde ese mismo pedido.'],
    3:['Domicilios y envíos','En Cartago el domicilio es gratis. Para otras ciudades, los productos se pagan por transferencia y el flete se paga a la transportadora al recibir.'],
    4:['Seguimiento o ayuda con un pedido','Abre Mis pedidos en la misma pestaña de tu compra, o usa el enlace privado si lo guardaste. Ahí puedes revisar el estado y usar «Necesito ayuda con este pedido» para escribirle a la tienda.'],
    5:['Crédito','Puedes comprar de contado sin registrarte. Con una cuenta puedes elegir Comprar a crédito en el pedido de Cartago para que AP lo revise manualmente. No pedimos fotografías ni una solicitud separada.'],
  };
  for(const [number,[label]] of Object.entries(answers)){
    const row=document.createElement('li'), option=document.createElement('button');
    option.type='button';option.className='secondary-btn';
    option.textContent=number+'. '+label;
    option.addEventListener('click',()=>respond(number));
    row.append(option);list.append(row);
  }
  const active=()=>!catalog.hidden&&!login.hidden;
  function menu(){
    output.textContent='¡Hola! ¿En qué te puedo ayudar? Toca una opción o escribe su número.';
    list.hidden=false;showOrders.hidden=true;input.value='';
  }
  function respond(selection=input.value){
    if(!panel.open||!active())return;
    const value=selection.trim();
    if(value==='0'){menu();return;}
    if(!Object.hasOwn(answers,value)){
      output.textContent='Escribe un número del 1 al 5, o 0 para volver al menú.';
      list.hidden=false;showOrders.hidden=true;return;
    }
    const [title,text]=answers[value];
    output.textContent=title+'\n\n'+text+'\n\nEscribe 0 para volver al menú.';
    list.hidden=true;showOrders.hidden=value!=='4';input.value='';
  }
  launcher.addEventListener('click',()=>{if(active()&&!panel.open){menu();panel.showModal();}});
  panel.querySelector('form').addEventListener('submit',event=>event.preventDefault());
  panel.querySelector('[data-faq-close]').addEventListener('click',()=>panel.close());
  send.addEventListener('click',()=>respond());
  showOrders.addEventListener('click',()=>{
    if(!active())return;
    panel.close();
    window.apGuestCheckout?.openOrders();
  });
  new MutationObserver(()=>{if(!active()&&panel.open)panel.close();})
    .observe(login,{attributes:true,subtree:true,attributeFilter:['hidden']});
})();
