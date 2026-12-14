
const SUPABASE_URL = 'https://edazffbsoslkwprogdiv.supabase.co';

const SUPABASE_KEY = 'sb_publishable_5BYHRIsSwOUJ0mm_O6HLIw_qJPDg5r2';

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

// Avisos de la aplicación
const toast = document.getElementById('toast');
let toastTimer;

function notify(message) {
  if (!toast) return;

  toast.textContent = message;
  toast.classList.add('show');

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, 2300);
}

// Navegación
document.querySelectorAll('[data-section]').forEach(button => {
  button.addEventListener('click', () => {
    const section = button.dataset.section;

    document.querySelectorAll('.bottom-nav button').forEach(b => {
      b.classList.toggle('active', b.dataset.section === section);
    });

    notify(
      section === 'Inicio'
        ? 'Estás en el inicio'
        : `Módulo «${section}»: pendiente de desarrollo`
    );
  });
});

// Cambio de tema
const themeBtn = document.getElementById('themeBtn');

if (themeBtn) {
  themeBtn.addEventListener('click', () => {
    document.body.classList.toggle('light');

    notify(
      document.body.classList.contains('light')
        ? 'Modo claro'
        : 'Modo oscuro'
    );
  });
}

// Registro del funcionamiento sin conexión
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(error => {
      console.error('Error del Service Worker:', error);
    });
  });
}

// Prueba de conexión con Supabase
async function probarConexion() {
  const aviso = document.querySelector('.notice');

  if (aviso) {
    aviso.innerHTML = `
      <strong>Conexión con Supabase</strong>
      <p>Comprobando conexión...</p>
    `;
  }

  try {
    const { error } = await supabaseClient
      .from('products')
      .select('id')
      .limit(1);

    if (error) {
      console.error('Error de Supabase:', error.message);

      if (aviso) {
        aviso.innerHTML = `
          <strong>Error de conexión</strong>
          <p>${error.message}</p>
        `;
      }

      return;
    }

    console.log('Conexión correcta con Supabase');

    if (aviso) {
      aviso.innerHTML = `
        <strong>¡Base de datos conectada!</strong>
        <p>AP ACCESORIOS ya puede consultar Supabase correctamente.</p>
      `;
    }

  } catch (error) {
    console.error('Error inesperado:', error);

    if (aviso) {
      aviso.innerHTML = `
        <strong>Error inesperado</strong>
        <p>No fue posible completar la conexión.</p>
      `;
    }
  }
}

probarConexion();
