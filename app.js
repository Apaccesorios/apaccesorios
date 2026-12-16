App 

const SUPABASE_URL = 'https://edazffbsoslkwprogdiv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_5BYHRIsSwOUJ0mm_O6HLIw_qJPDg5r2';

const BUCKET_NAME = 'productos';
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

// ==================================================
// OBTENER ENLACE SEGURO DE DOCUMENTOS DE CRÉDITO
// ==================================================

async function obtenerUrlDocumentoCredito(ruta) {
  if (!ruta) return null;

  const { data, error } = await supabaseClient.storage
    .from('documentos_credito')
    .createSignedUrl(ruta, 300);

  if (error) {
    console.error('Error abriendo documento:', error);
    return null;
  }

  return data.signedUrl;
}

// ==================================================
// ELEMENTOS PRINCIPALES
// ==================================================

const loginSection = document.getElementById('loginSection');
const registerSection = document.getElementById('registerSection');
const adminSection = document.getElementById('adminSection');
const customerSection = document.getElementById('customerSection');
const resetPasswordSection = document.getElementById('resetPasswordSection');
const resetPasswordMessage = document.getElementById('resetPasswordMessage');

const loginForm = document.getElementById('loginForm');
const loginMessage = document.getElementById('loginMessage');
const registerForm = document.getElementById('registerForm');
const registerMessage = document.getElementById('registerMessage');
const registerBtn = document.getElementById('registerBtn');

const productForm = document.getElementById('productForm');
const productList = document.getElementById('productList');
const productMessage = document.getElementById('productMessage');
const productImage = document.getElementById('productImage');
const imagePreview = document.getElementById('imagePreview');
const saveProductBtn = document.getElementById('saveProductBtn');
const customerName = document.getElementById('customerName');
const customerCatalog = document.getElementById('customerCatalog');
const customerMessage = document.getElementById('customerMessage');
const customerSearch = document.getElementById('customerSearch');
const customerCategory = document.getElementById('customerCategory');


const customerCatalogView = document.getElementById('customerCatalogView');
const customerOrdersView = document.getElementById('customerOrdersView');
const customerCreditsView = document.getElementById('customerCreditsView');
const customerAPeopleView = document.getElementById('customerAPeopleView');
const customerAPeopleTab = document.getElementById('customerAPeopleTab');
const customerCreditsContent = document.getElementById('customerCreditsContent');
const customerOrdersList = document.getElementById('customerOrdersList');
const customerOrdersMessage = document.getElementById('customerOrdersMessage');
const customerOrdersCount = document.getElementById('customerOrdersCount');

const toast = document.getElementById('toast');

// ==================================================
// VARIABLES GENERALES
// ==================================================

let currentImageUrl = '';
let previewObjectUrl = null;

let customerProducts = [];
let adminProducts = [];
let adminCustomers = [];
let selectedAdminCategory = '';

let carrito = new Map();
let enviandoPedido = false;

let adminOrders = [];
let cargandoPedidos = false;
let procesandoPedido = false;

let customerOrders = [];
let cargandoPedidosCliente = false;

let cargandoCreditosCliente = false;

let mediosPagoDisponibles = [];
let tipoPagoSeleccionado = 'contado';
let medioPagoSeleccionado = '';
let modalidadContadoSeleccionada = '';
let comprobanteCompraSeleccionado = null;
let frecuenciaSeleccionada = 'weekly';
let checkoutAbierto = false;

// ==================================================
// NAVEGACIÓN ADMINISTRATIVA
// ==================================================


const adminViews = {
  home: document.getElementById('adminHomeView'),
  products: document.getElementById('adminProductsView'),
  register: document.getElementById('adminRegisterView'),
  orders: document.getElementById('adminOrdersView'),
  customers: document.getElementById('adminCustomersView'),
  more: document.getElementById('adminMoreView'),
  credits: document.getElementById('adminCreditsView'),
  apeople: document.getElementById('adminAPeopleView')
};


// ==================================================
// MENSAJES
// ==================================================

function notify(message) {
  if (!toast) return;

  toast.textContent = message;
  toast.classList.add('show');

  setTimeout(() => toast.classList.remove('show'), 3000);
}

// ==================================================
// FORMATO DE DINERO
// ==================================================

function money(value) {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0
  }).format(Number(value) || 0);
}

// ==================================================
// FORMATO DE FECHA
// ==================================================

function formatoFecha(fecha) {
  if (!fecha) return 'Fecha no disponible';

  const date = new Date(fecha);

  if (Number.isNaN(date.getTime())) {
    return 'Fecha no disponible';
  }

  return new Intl.DateTimeFormat('es-CO', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date);
}

// ==================================================
// ESTADOS DE PEDIDOS
// ==================================================

const etiquetasEstadoPedido = {
  pending: 'Pendiente',
  confirmed: 'Confirmado',
  preparing: 'En preparación',
  shipped: 'Enviado',
  delivered: 'Entregado',
  cancelled: 'Cancelado'
};

// El administrador no puede marcar un pedido como entregado.
// La entrega debe ser confirmada por el cliente.

const siguientesEstadosPedido = {
  pending: ['confirmed'],
  confirmed: ['preparing'],
  preparing: ['shipped'],
  shipped: [],
  delivered: [],
  cancelled: []
};

// ==================================================
// ESTILOS ADICIONALES DEL CLIENTE
// ==================================================

function instalarEstilosPedidosCliente() {
  if (document.getElementById('customerOrdersStyles')) return;

  const style = document.createElement('style');
  style.id = 'customerOrdersStyles';

  style.textContent = `
    .customer-tabs {
      display: flex;
      gap: 10px;
      margin: 20px 0;
      padding: 5px;
      border-radius: 14px;
      background: var(--card, #171717);
    }

    .customer-tab {
      flex: 1;
      border: 0;
      border-radius: 10px;
      padding: 13px 10px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }

    .customer-tab.active {
      background: var(--accent, #e5b52b);
      color: #111;
    }

    .customer-tab span {
      margin-right: 6px;
    }

    .customer-view {
      width: 100%;
    }

    .customer-order-card {
      margin: 14px 0;
      padding: 18px;
      border: 1px solid var(--border, #333);
      border-radius: 16px;
      background: var(--card, #171717);
    }

    .customer-order-card h3 {
      margin: 0 0 10px;
    }

    .customer-order-status {
      margin: 12px 0;
      font-weight: 800;
    }

    .customer-order-progress {
      display: flex;
      justify-content: space-between;
      gap: 5px;
      margin: 22px 0;
    }

    .customer-order-step {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 7px;
      text-align: center;
      opacity: .45;
    }

    .customer-order-step.completed {
      opacity: 1;
    }

    .customer-order-circle {
      display: grid;
      place-items: center;
      width: 29px;
      height: 29px;
      border: 2px solid currentColor;
      border-radius: 50%;
      font-size: 12px;
      font-weight: 800;
    }

    .customer-order-step.current .customer-order-circle {
      background: var(--accent, #e5b52b);
      border-color: var(--accent, #e5b52b);
      color: #111;
    }

    .customer-order-step small {
      font-size: 10px;
      line-height: 1.3;
    }

    .customer-order-cancelled {
      padding: 12px;
      border-radius: 10px;
      background: rgba(220, 50, 50, .12);
      color: #e66;
      font-weight: 700;
    }

    .customer-order-items {
      margin: 10px 0;
    }

    .customer-order-items p {
      padding: 8px 0;
      border-bottom: 1px solid var(--border, #333);
      font-size: 14px;
    }

    .customer-order-total {
      display: block;
      margin-top: 14px;
      font-size: 18px;
    }

    .customer-delivery-confirm {
      width: 100%;
      margin-top: 15px;
      padding: 14px;
      border: 0;
      border-radius: 12px;
      background: var(--accent, #e5b52b);
      color: #111;
      font-weight: 800;
      cursor: pointer;
    }

    .customer-delivery-confirm:disabled {
      opacity: .6;
      cursor: wait;
    }

    @media (max-width: 420px) {
      .customer-order-progress {
        gap: 2px;
      }

      .customer-order-step small {
        font-size: 9px;
      }

      .customer-order-circle {
        width: 25px;
        height: 25px;
      }
    }
  `;

  document.head.appendChild(style);
}

// ==================================================
// ESTILOS DEL CHECKOUT
// ==================================================

function instalarEstilosCheckout() {
  if (document.getElementById('checkoutStyles')) return;

  const style = document.createElement('style');
  style.id = 'checkoutStyles';

  style.textContent = `
    #checkoutArea {
      margin-top: 18px;
      padding: 18px;
      border: 1px solid var(--border, #444);
      border-radius: 15px;
      background: var(--card, #171717);
    }

    #checkoutArea h3 {
      margin-top: 0;
    }

    .checkout-option {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 14px;
      margin: 10px 0;
      border: 1px solid var(--border, #444);
      border-radius: 12px;
      cursor: pointer;
    }

    .checkout-option:has(input:checked) {
      border-color: var(--accent, #e5b52b);
      background: rgba(229, 181, 43, .08);
    }

    .checkout-option input {
      margin-top: 4px;
      accent-color: var(--accent, #e5b52b);
    }

    .checkout-option strong {
      display: block;
      margin-bottom: 4px;
    }

    .checkout-option small {
      display: block;
      opacity: .8;
      line-height: 1.4;
    }

    .checkout-field {
      margin: 15px 0;
    }

    .checkout-field label {
      display: block;
      margin-bottom: 8px;
      font-weight: 700;
    }

    .checkout-field select {
      width: 100%;
      padding: 12px;
      border-radius: 10px;
      border: 1px solid var(--border, #444);
      background: var(--card, #171717);
      color: inherit;
      font: inherit;
    }

    .checkout-payment-detail {
      margin-top: 12px;
      padding: 14px;
      border-radius: 10px;
      background: rgba(229, 181, 43, .08);
      line-height: 1.6;
      overflow-wrap: anywhere;
    }

    .checkout-summary {
      margin: 18px 0;
      padding: 14px;
      border-radius: 12px;
      background: rgba(229, 181, 43, .08);
    }

    .checkout-summary strong {
      display: block;
      margin-top: 8px;
      font-size: 19px;
    }

    .checkout-actions {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-top: 16px;
    }

    .checkout-actions button {
      width: 100%;
      padding: 14px;
      border: 0;
      border-radius: 11px;
      font: inherit;
      font-weight: 800;
      cursor: pointer;
    }

    #checkoutSubmitBtn {
      background: var(--accent, #e5b52b);
      color: #111;
    }

    #checkoutBackBtn {
      background: transparent;
      color: inherit;
      border: 1px solid var(--border, #444);
    }

    .checkout-message {
      margin-top: 12px;
      line-height: 1.5;
      overflow-wrap: anywhere;
    }
  `;

  document.head.appendChild(style);
}

// ==================================================
// OCULTAR PANTALLAS GENERALES
// ==================================================

function ocultarTodasLasPantallas() {
  if (loginSection) loginSection.hidden = true;
  if (registerSection) registerSection.hidden = true;
  if (adminSection) adminSection.hidden = true;
  if (customerSection) customerSection.hidden = true;
  if (resetPasswordSection) resetPasswordSection.hidden = true;
}

function showLogin(message = '') {
  ocultarTodasLasPantallas();
  if (loginSection) loginSection.hidden = false;
  if (loginMessage) loginMessage.textContent = message;
}

function showRegister() {
  ocultarTodasLasPantallas();
  if (registerSection) registerSection.hidden = false;
  if (registerMessage) registerMessage.textContent = '';
}

function showResetPassword() {
  ocultarTodasLasPantallas();
  if (resetPasswordSection) resetPasswordSection.hidden = false;
  if (resetPasswordMessage) resetPasswordMessage.textContent = '';
}

// ==================================================
// NAVEGACIÓN ADMINISTRATIVA
// ==================================================


function mostrarVistaAdmin(nombre) {
  if (!adminViews[nombre]) return;

  Object.entries(adminViews).forEach(([key, section]) => {
    if (section) section.hidden = key !== nombre;
  });

  document.querySelectorAll('[data-admin-view]').forEach(button => {
    button.classList.toggle(
      'active',
      button.dataset.adminView === nombre
    );
  });

  if (nombre === 'products') cargarProductos();
  if (nombre === 'orders') cargarPedidos();
  if (nombre === 'customers') cargarClientes();
  if (nombre === 'credits') cargarSolicitudesCreditoAdmin();

  if (nombre === 'register') {
    setTimeout(() => {
      document.getElementById('productName')?.focus({
        preventScroll: true
      });
    }, 50);
  }
}


function showAdmin() {
  ocultarTodasLasPantallas();
  if (adminSection) adminSection.hidden = false;

  const connStatus = document.getElementById('connectionStatus');
  if (connStatus) connStatus.textContent = 'Conectada';

  mostrarVistaAdmin('home');
  cargarProductos();
}

document.querySelectorAll('[data-admin-view]').forEach(button => {
  button.addEventListener('click', () => {
    mostrarVistaAdmin(button.dataset.adminView);
  });
});

document.querySelectorAll('[data-admin-go]').forEach(button => {
  button.addEventListener('click', () => {
    mostrarVistaAdmin(button.dataset.adminGo);
  });
});

// ==================================================
// ABRIR FICHA DE CLIENTE
// ==================================================

document.getElementById('adminCustomersList')
  ?.addEventListener('click', event => {
    const button = event.target.closest('[data-customer-detail]');
    if (!button) return;

    abrirFichaCliente(button.dataset.customerDetail);
  });

// ==================================================
// SOLICITUDES DE CRÉDITO - ADMINISTRADOR
// ==================================================

async function cargarSolicitudesCreditoAdmin() {
  const contenedor = document.getElementById('adminCreditApplications');
  if (!contenedor) return;

  contenedor.innerHTML = `
    <p class="muted">Consultando solicitudes de crédito...</p>
  `;

  try {
    const { data, error } = await supabaseClient
      .from('credit_applications')
      .select(`
        id,
        customer_id,
        requested_limit,
        approved_limit,
        status,
        document_front_path,
        document_back_path,
        selfie_path,
        customer_observations,
        admin_observations,
        created_at,
        customers (
          full_name,
          cedula,
          phone,
          email,
          address,
          city,
          barrio
        )
      `)
      .order('created_at', { ascending: false });

    if (error) throw error;

    if (!data || data.length === 0) {
      contenedor.innerHTML = `
        <p class="customer-empty">
          No hay solicitudes de crédito registradas.
        </p>
      `;
      return;
    }

    const fichas = await Promise.all(data.map(async solicitud => {
      const cliente = solicitud.customers || {};

      const [fotoFrontal, fotoPosterior, fotoSelfie] = await Promise.all([
        obtenerUrlDocumentoCredito(solicitud.document_front_path),
        obtenerUrlDocumentoCredito(solicitud.document_back_path),
        obtenerUrlDocumentoCredito(solicitud.selfie_path)
      ]);

      const puedeRevisar = [
        'pending',
        'correction_required'
      ].includes(solicitud.status);

      const estados = {
        pending: 'Pendiente de revisión',
        approved: 'Aprobada',
        rejected: 'Rechazada',
        correction_required: 'Correcciones solicitadas'
      };

      return `
        <article class="customer-detail-section credit-application-card">

          <h3>${escapeHTML(cliente.full_name || 'Cliente sin nombre')}</h3>

          <p><strong>Cédula:</strong> ${escapeHTML(cliente.cedula || 'No registrada')}</p>
          <p><strong>Teléfono:</strong> ${escapeHTML(cliente.phone || 'No registrado')}</p>
          <p><strong>Correo:</strong> ${escapeHTML(cliente.email || 'No registrado')}</p>
          <p><strong>Dirección:</strong> ${escapeHTML(cliente.address || 'No registrada')}</p>
          <p><strong>Ciudad:</strong> ${escapeHTML(cliente.city || 'No registrada')}</p>
          <p><strong>Barrio:</strong> ${escapeHTML(cliente.barrio || 'No registrado')}</p>

          <hr>

          <p><strong>Cupo solicitado:</strong>
            ${money(solicitud.requested_limit)}
          </p>

          <p><strong>Estado:</strong>
            ${escapeHTML(estados[solicitud.status] || solicitud.status)}
          </p>

          <p><strong>Fecha:</strong>
            ${escapeHTML(new Date(solicitud.created_at).toLocaleDateString('es-CO'))}
          </p>

          <p><strong>Observaciones del cliente:</strong>
            ${escapeHTML(solicitud.customer_observations || 'Ninguna')}
          </p>

          <p><strong>Observaciones administrativas:</strong>
            ${escapeHTML(solicitud.admin_observations || 'Ninguna')}
          </p>

          <div class="credit-documents">
            <h4>Documentos del cliente</h4>

            <p><strong>Cédula - parte frontal:</strong>
              ${fotoFrontal
                ? `<a href="${fotoFrontal}" target="_blank" rel="noopener" class="credit-document-link">Ver fotografía</a>`
                : 'No disponible'}
            </p>

            <p><strong>Cédula - parte posterior:</strong>
              ${fotoPosterior
                ? `<a href="${fotoPosterior}" target="_blank" rel="noopener" class="credit-document-link">Ver fotografía</a>`
                : 'No disponible'}
            </p>

            <p><strong>Foto tipo selfie:</strong>
              ${fotoSelfie
                ? `<a href="${fotoSelfie}" target="_blank" rel="noopener" class="credit-document-link">Ver fotografía</a>`
                : 'No disponible'}
            </p>
          </div>

          ${puedeRevisar ? `
            <hr>

            <div class="credit-review-controls">

              <h4>Revisar solicitud</h4>

              <label>
                Cupo que deseas aprobar
              </label>

              <input
                type="number"
                class="credit-approved-limit"
                min="1"
                step="1000"
                value="${Number(solicitud.requested_limit)}"
              >

              <label>
                Observaciones administrativas
              </label>

              <textarea
                class="credit-admin-observations"
                rows="3"
                placeholder="Escribe aquí las observaciones..."
              >${escapeHTML(solicitud.admin_observations || '')}</textarea>

              <div class="credit-review-actions">

                <button
                  type="button"
                  class="primary-btn"
                  data-credit-decision="approved"
                  data-application-id="${escapeHTML(solicitud.id)}"
                >
                  Aprobar solicitud
                </button>

                <button
                  type="button"
                  class="credit-action-btn"
                  data-credit-decision="correction_required"
                  data-application-id="${escapeHTML(solicitud.id)}"
                >
                  Solicitar correcciones
                </button>

                <button
                  type="button"
                  class="credit-action-btn"
                  data-credit-decision="rejected"
                  data-application-id="${escapeHTML(solicitud.id)}"
                >
                  Rechazar solicitud
                </button>

              </div>

            </div>
          ` : ''}

        </article>
      `;
    }));

    contenedor.innerHTML = fichas.join('');

    contenedor.onclick = async event => {
      const boton = event.target.closest('[data-credit-decision]');
      if (!boton) return;

      const decision = boton.dataset.creditDecision;
      const applicationId = boton.dataset.applicationId;
      const ficha = boton.closest('.credit-application-card');
      if (!ficha) return;

      const observaciones = ficha
        .querySelector('.credit-admin-observations')
        ?.value.trim() || '';

      let cupoAprobado = null;

      if (decision === 'approved') {
        cupoAprobado = Number(
          ficha.querySelector('.credit-approved-limit')?.value
        );

        if (!Number.isFinite(cupoAprobado) || cupoAprobado <= 0) {
          alert('Ingresa un cupo aprobado válido.');
          return;
        }
      }

      const mensajes = {
        approved: '¿Confirmas que deseas aprobar esta solicitud?',
        rejected: '¿Confirmas que deseas rechazar esta solicitud?',
        correction_required: '¿Deseas solicitar correcciones al cliente?'
      };

      if (!confirm(mensajes[decision])) return;

      try {
        boton.disabled = true;
        boton.textContent = 'Procesando...';

        const { data, error } = await supabaseClient.rpc(
          'admin_revisar_solicitud_credito',
          {
            p_application_id: applicationId,
            p_decision: decision,
            p_approved_limit: cupoAprobado,
            p_observations: observaciones || null
          }
        );

        if (error) throw error;

        if (data && data.success === false) {
          throw new Error(data.message || 'No se pudo revisar la solicitud.');
        }

        alert(data?.message || 'Solicitud revisada correctamente.');
        await cargarSolicitudesCreditoAdmin();

      } catch (error) {
        console.error('Error revisando solicitud:', error);
        alert('No fue posible procesar la solicitud: ' + error.message);
        boton.disabled = false;
        boton.textContent = 'Intentar nuevamente';
      }
    };

  } catch (error) {
    console.error('Error cargando solicitudes de crédito:', error);

    contenedor.innerHTML = `
      <p class="message">
        No fue posible cargar las solicitudes: ${escapeHTML(error.message)}
      </p>
    `;
  }
}

// ==================================================
// ABRIR FICHA INDIVIDUAL DEL CLIENTE
// ==================================================

function abrirFichaCliente(customerId) {
  const cliente = adminCustomers.find(item => item.id === customerId);

  if (!cliente) {
    alert('No se encontró la información del cliente.');
    return;
  }

  const detalle = document.getElementById('adminCustomerDetail');
  const lista = document.getElementById('adminCustomersList');
  if (!detalle || !lista) return;

  lista.hidden = true;
  detalle.hidden = false;

  detalle.innerHTML = `
    <div class="customer-detail-header">
      <button
        type="button"
        class="btn-secondary"
        id="volverListaClientes"
      >
        ← Volver a clientes
      </button>

      <p class="eyebrow">GESTIÓN DE CLIENTES</p>
      <h2>${escapeHTML(cliente.full_name)}</h2>
      <p class="muted">Ficha integral del cliente</p>
    </div>

    <nav class="customer-detail-nav">
      <button
        type="button"
        class="customer-tab-btn active"
        data-customer-tab="information"
        aria-selected="true"
      >
        Información
      </button>

      <button
        type="button"
        class="customer-tab-btn"
        data-customer-tab="purchases"
        aria-selected="false"
      >
        Compras
      </button>

      <button
        type="button"
        class="customer-tab-btn"
        data-customer-tab="credits"
        aria-selected="false"
      >
        Créditos
      </button>

      <button
        type="button"
        class="customer-tab-btn"
        data-customer-tab="payments"
        aria-selected="false"
      >
        Pagos
      </button>
    </nav>

    <section
      class="customer-detail-section"
      data-customer-panel="information"
    >
      <h3>Información personal</h3>

      <div class="customer-info-grid">
        <div class="customer-info-item">
          <small>Nombre completo</small>
          <p>${escapeHTML(cliente.full_name)}</p>
        </div>

        <div class="customer-info-item">
          <small>Cédula</small>
          <p>${escapeHTML(cliente.cedula || 'No registrada')}</p>
        </div>

        <div class="customer-info-item">
          <small>Teléfono</small>
          <p>${escapeHTML(cliente.phone || 'No registrado')}</p>
        </div>

        <div class="customer-info-item">
          <small>Correo electrónico</small>
          <p>${escapeHTML(cliente.email || 'No registrado')}</p>
        </div>

        <div class="customer-info-item">
          <small>Dirección</small>
          <p>${escapeHTML(cliente.address || 'No registrada')}</p>
        </div>

        <div class="customer-info-item">
          <small>Barrio</small>
          <p>${escapeHTML(cliente.barrio || 'No registrado')}</p>
        </div>

        <div class="customer-info-item">
          <small>Ciudad</small>
          <p>${escapeHTML(cliente.city || 'No registrada')}</p>
        </div>
      </div>
    </section>

    <section
      class="customer-detail-section"
      data-customer-panel="purchases"
      hidden
    >
      <h3>Historial de compras</h3>
      <div id="customerPurchasesContent">
        <p class="muted">Selecciona este apartado para cargar las compras.</p>
      </div>
    </section>

    <section
      class="customer-detail-section"
      data-customer-panel="credits"
      hidden
    >
      <h3>Resumen de créditos</h3>

      <div id="adminCustomerCreditsContent">
        <p class="muted">
          Selecciona este apartado para consultar los créditos.
        </p>
      </div>
    </section>

    <section
      class="customer-detail-section"
      data-customer-panel="payments"
      hidden
    >
      <h3>Historial de pagos</h3>
      <p class="muted">
        Aquí aparecerán los abonos, comprobantes, pagos verificados
        y saldos pendientes.
      </p>
    </section>
  `;

  document.getElementById('volverListaClientes')
    ?.addEventListener('click', () => {
      detalle.hidden = true;
      lista.hidden = false;
    });

  detalle.querySelectorAll('[data-customer-tab]')
    .forEach(boton => {
      boton.addEventListener('click', () => {
        const apartado = boton.dataset.customerTab;

        detalle.querySelectorAll('[data-customer-tab]')
          .forEach(item => {
            const activo = item === boton;
            item.classList.toggle('active', activo);
            item.setAttribute('aria-selected', String(activo));
          });

        detalle.querySelectorAll('[data-customer-panel]')
          .forEach(panel => {
            panel.hidden = panel.dataset.customerPanel !== apartado;
          });

        if (apartado === 'purchases') {
          cargarComprasCliente(customerId);
        }

        if (apartado === 'credits') {
          cargarCreditosCliente(customerId, 'adminCustomerCreditsContent');
        }
      });
    });
}

async function cargarComprasCliente(customerId) {
  const contenedor = document.getElementById('customerPurchasesContent');
  if (!contenedor) return;

  contenedor.innerHTML = `
    <p class="muted">Cargando historial de compras...</p>
  `;

  try {
    const { data, error } = await supabaseClient
      .from('sales')
      .select(`
        id,
        sale_date,
        total,
        payment_type,
        payment_mode,
        status,
        repayment_frequency,
        sale_items (
          id,
          product_name,
          quantity,
          unit_price,
          subtotal
        )
      `)
      .eq('customer_id', customerId)
      .order('sale_date', { ascending: false });

    if (error) throw error;

    const compras = data || [];

    if (!compras.length) {
      contenedor.innerHTML = `
        <p class="muted">
          Este cliente todavía no tiene compras registradas.
        </p>
      `;
      return;
    }

    contenedor.innerHTML = compras.map(compra => {
      const productos = compra.sale_items || [];
      const estado = String(compra.status || 'Sin estado').replace(/_/g, ' ');
      const tipoPago = String(compra.payment_type || 'No registrado').replace(/_/g, ' ');
      const modalidad = compra.payment_mode
        ? String(compra.payment_mode).replace(/_/g, ' ')
        : '';

      return `
        <article class="customer-purchase-card">

          <div class="customer-purchase-header">
            <div>
              <small>Pedido</small>
              <h4>#${escapeHTML(String(compra.id).slice(0, 8))}</h4>
            </div>

            <span class="customer-purchase-status">
              ${escapeHTML(estado)}
            </span>
          </div>

          <p class="customer-purchase-date">
            ${escapeHTML(formatoFecha(compra.sale_date))}
          </p>

          <div class="customer-purchase-data">
            <p>
              <small>Tipo de pago</small>
              <strong>${escapeHTML(tipoPago)}</strong>
            </p>

            ${modalidad ? `
              <p>
                <small>Modalidad</small>
                <strong>${escapeHTML(modalidad)}</strong>
              </p>
            ` : ''}

            ${compra.repayment_frequency ? `
              <p>
                <small>Frecuencia</small>
                <strong>${escapeHTML(compra.repayment_frequency)}</strong>
              </p>
            ` : ''}
          </div>

          <div class="customer-purchase-products">
            <h5>Productos</h5>

            ${productos.length ? productos.map(producto => `
              <div class="customer-purchase-product">
                <div>
                  <strong>${escapeHTML(producto.product_name)}</strong>
                  <small>
                    ${Number(producto.quantity) || 0} unidad(es)
                    × ${money(producto.unit_price)}
                  </small>
                </div>

                <strong>${money(producto.subtotal)}</strong>
              </div>
            `).join('') : `
              <p class="muted">No hay productos asociados.</p>
            `}
          </div>

          <div class="customer-purchase-total">
            <span>Total del pedido</span>
            <strong>${money(compra.total)}</strong>
          </div>

        </article>
      `;
    }).join('');

  } catch (error) {
    console.error('Error cargando compras del cliente:', error);

    contenedor.innerHTML = `
      <p class="muted">
        No fue posible cargar las compras.
        ${escapeHTML(error.message)}
      </p>
    `;
  }
}

// ==================================================
// ACTUALIZAR RESUMEN DE CUPO DEL CLIENTE
// ==================================================

async function cargarResumenCupoCliente() {
  try {
    const elementoBarra = document.getElementById('customerCreditProgress');
    if (!elementoBarra) return;

    const { data: userData, error: userError } =
      await supabaseClient.auth.getUser();

    if (userError) throw userError;

    const user = userData.user;
    if (!user) throw new Error('Sesión no activa.');

    const { data: customer, error: customerError } =
      await supabaseClient
        .from('customers')
        .select('id')
        .eq('user_id', user.id)
        .single();

    if (customerError) throw customerError;

    const { data: account, error: accountError } =
      await supabaseClient
        .from('credit_accounts')
        .select('approved_limit, used_balance, available_balance, account_status')
        .eq('customer_id', customer.id)
        .maybeSingle();

    if (accountError) throw accountError;

    const total = Number(account?.approved_limit ?? 0);
    const disponible = Number(account?.available_balance ?? 0);

    const elementoValor = document.getElementById('customerCreditLimitLabel');
    if (elementoValor) {
      elementoValor.textContent = money(disponible);
    }

    const elementoCupoAprobado = document.getElementById('customerCreditApprovedLabel');
    if (elementoCupoAprobado) {
      elementoCupoAprobado.textContent = `Cupo aprobado: ${money(total)}`;
    }

    const porcentaje = total > 0
      ? Math.max(0, Math.min(100, (disponible / total) * 100))
      : 0;

    const intensidad = 1 - (porcentaje / 100);

    const dorado = { r: 214, g: 173, b: 85 };
    const rojo = { r: 220, g: 53, b: 53 };

    const r = Math.round(dorado.r + (rojo.r - dorado.r) * intensidad);
    const g = Math.round(dorado.g + (rojo.g - dorado.g) * intensidad);
    const b = Math.round(dorado.b + (rojo.b - dorado.b) * intensidad);

    elementoBarra.style.width = `${porcentaje}%`;
    elementoBarra.style.backgroundColor = `rgb(${r}, ${g}, ${b})`;

  } catch (error) {
    console.error('Error actualizando el resumen del cupo:', error);
  }
}

// ==================================================
// NAVEGACIÓN DEL CLIENTE
// ==================================================

function showCustomer(profile) {
  ocultarTodasLasPantallas();
  if (customerSection) customerSection.hidden = false;

  instalarEstilosPedidosCliente();
  instalarEstilosCheckout();

  if (customerName) {
    customerName.textContent = profile.full_name || 'cliente';
  }

  if (customerSearch) customerSearch.value = '';
  if (customerCategory) customerCategory.value = '';

  mostrarVistaCliente('catalog');
  cargarResumenCupoCliente();

  prepararInterfazCarrito();
  renderizarCarrito();

  cargarCatalogoClientes();
}


function mostrarVistaCliente(nombre) {
  if (customerCatalogView) {
    customerCatalogView.hidden = nombre !== 'catalog';
  }

  if (customerOrdersView) {
    customerOrdersView.hidden = nombre !== 'orders';
  }

  if (customerCreditsView) {
    customerCreditsView.hidden = nombre !== 'credits';
  }

  if (customerAPeopleView) {
    customerAPeopleView.hidden = nombre !== 'apeople';
  }

  document.querySelectorAll('[data-customer-view]').forEach(button => {
    button.classList.toggle(
      'active',
      button.dataset.customerView === nombre
    );
  });

  if (nombre === 'orders') cargarPedidosCliente();
  if (nombre === 'credits') cargarCreditosCliente();
}


document.querySelectorAll('[data-customer-view]').forEach(button => {
  button.addEventListener('click', () => {
    mostrarVistaCliente(button.dataset.customerView);
  });
});

document.getElementById('refreshCustomerOrdersBtn')
  ?.addEventListener('click', cargarPedidosCliente);

// ==================================================
// CAMBIAR ENTRE INICIO Y REGISTRO
// ==================================================

document.getElementById('showRegisterBtn')
  ?.addEventListener('click', showRegister);

document.getElementById('backToLoginBtn')
  ?.addEventListener('click', () => {
    registerForm?.reset();
    showLogin();
  });

// ==================================================
// REGISTRO DE CLIENTES
// ==================================================

registerForm?.addEventListener('submit', async (event) => {
  event.preventDefault();

  if (registerBtn) registerBtn.disabled = true;
  if (registerMessage) registerMessage.textContent = 'Creando tu cuenta...';

  try {
    const fullName = document.getElementById('registerName').value.trim();
    const cedula = document.getElementById('registerCedula').value.trim();
    const phone = document.getElementById('registerPhone').value.trim();
    const email = document.getElementById('registerEmail').value.trim();
    const password = document.getElementById('registerPassword').value;
    const address = document.getElementById('registerAddress').value.trim();
    const barrio = document.getElementById('registerBarrio').value.trim();
    const city = document.getElementById('registerCity').value.trim();

    if (
      !fullName || !cedula || !phone || !email ||
      !password || !address || !barrio || !city
    ) {
      if (registerMessage) registerMessage.textContent = 'Completa todos los campos.';
      return;
    }

    if (password.length < 6) {
      if (registerMessage) {
        registerMessage.textContent = 'La contraseña debe tener al menos 6 caracteres.';
      }
      return;
    }

    if (!/^\d+$/.test(cedula)) {
      if (registerMessage) {
        registerMessage.textContent = 'Escribe la cédula solamente con números.';
      }
      return;
    }

    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: window.location.origin + window.location.pathname,
        data: {
          full_name: fullName,
          cedula,
          phone,
          address,
          barrio,
          city
        }
      }
    });

    if (error) throw error;

    if (!data.user) {
      throw new Error('No se pudo crear la cuenta. Intenta nuevamente.');
    }

    registerForm.reset();

    showLogin(
      '¡Cuenta creada! Revisa tu correo electrónico y confirma tu dirección para activar tu cuenta. Después podrás iniciar sesión.'
    );

  } catch (error) {
    console.error('Error en el registro:', error);

    let message = error.message || 'No se pudo crear la cuenta.';

    if (
      message.toLowerCase().includes('customers_cedula_unique') ||
      message.toLowerCase().includes('duplicate key')
    ) {
      message = 'Esta cédula ya está registrada.';
    }

    if (
      message.toLowerCase().includes('already registered') ||
      message.toLowerCase().includes('user already registered')
    ) {
      message = 'Este correo ya tiene una cuenta registrada.';
    }

    if (registerMessage) registerMessage.textContent = 'Error: ' + message;

  } finally {
    if (registerBtn) registerBtn.disabled = false;
  }
});

// ==================================================
// OBTENER PERFIL Y DIRIGIR SEGÚN EL ROL
// ==================================================

async function dirigirSegunRol(user) {
  const { data: profile, error: profileError } = await supabaseClient
    .from('profiles')
    .select('full_name, role')
    .eq('id', user.id)
    .single();

  if (profileError || !profile) {
    await supabaseClient.auth.signOut();
    showLogin(
      'No se encontró el perfil de esta cuenta. Contacta al administrador.'
    );
    return;
  }

  if (profile.role === 'admin') {
    notify('Bienvenido al panel administrativo');
    showAdmin();
    return;
  }

  if (profile.role === 'customer') {
    notify('Bienvenido a AP ACCESORIOS');
    showCustomer(profile);
    return;
  }

  await supabaseClient.auth.signOut();
  showLogin('Esta cuenta no tiene un rol autorizado para ingresar.');
}

// ==================================================
// INICIAR SESIÓN
// ==================================================

if (loginForm) {
  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    if (loginMessage) loginMessage.textContent = 'Verificando acceso...';

    const submitButton = loginForm.querySelector('button[type="submit"]');
    if (submitButton) submitButton.disabled = true;

    try {
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value;

      const { data, error } = await supabaseClient.auth.signInWithPassword({
        email,
        password
      });

      if (error) {
        if (loginMessage) {
          loginMessage.textContent =
            'No se pudo iniciar sesión. Verifica tu correo y contraseña. Si acabas de registrarte, confirma primero tu correo.';
        }
        return;
      }

      await dirigirSegunRol(data.user);

    } catch (error) {
      console.error('Error al iniciar sesión:', error);
      if (loginMessage) {
        loginMessage.textContent =
          'Ocurrió un error al iniciar sesión. Intenta nuevamente.';
      }

    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  });
}

// ==================================================
// RECUPERAR CONTRASEÑA
// ==================================================

const forgotPasswordBtn = document.getElementById('forgotPasswordBtn');

if (forgotPasswordBtn) {
  forgotPasswordBtn.addEventListener('click', async () => {
    const email = document.getElementById('email').value.trim();

    if (!email) {
      if (loginMessage) {
        loginMessage.textContent =
          'Escribe tu correo electrónico para recuperar tu contraseña.';
      }
      return;
    }

    forgotPasswordBtn.disabled = true;
    if (loginMessage) {
      loginMessage.textContent = 'Enviando solicitud de recuperación...';
    }

    try {
      const { error } = await supabaseClient.auth.resetPasswordForEmail(
        email,
        {
          redirectTo: window.location.origin + window.location.pathname
        }
      );

      if (error) throw error;

      if (loginMessage) {
        loginMessage.textContent =
          'Si el correo está registrado, recibirás un enlace para recuperar tu contraseña. Revisa también la carpeta de spam.';
      }

    } catch (error) {
      console.error('Error al recuperar contraseña:', error);
      if (loginMessage) {
        loginMessage.textContent =
          'No se pudo enviar el correo. Intenta nuevamente.';
      }

    } finally {
      forgotPasswordBtn.disabled = false;
    }
  });
}

// ==================================================
// GUARDAR NUEVA CONTRASEÑA
// ==================================================

const resetPasswordForm = document.getElementById('resetPasswordForm');

if (resetPasswordForm) {
  resetPasswordForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    const newPassword = document.getElementById('newPassword').value;
    const confirmNewPassword = document.getElementById('confirmNewPassword').value;
    const resetMessage = document.getElementById('resetPasswordMessage');
    const submitButton = resetPasswordForm.querySelector('button[type="submit"]');

    if (newPassword.length < 6) {
      if (resetMessage) {
        resetMessage.textContent = 'La contraseña debe tener mínimo 6 caracteres.';
      }
      return;
    }

    if (newPassword !== confirmNewPassword) {
      if (resetMessage) {
        resetMessage.textContent = 'Las contraseñas no coinciden.';
      }
      return;
    }

    if (submitButton) submitButton.disabled = true;
    if (resetMessage) resetMessage.textContent = 'Actualizando contraseña...';

    try {
      const { error } = await supabaseClient.auth.updateUser({
        password: newPassword
      });

      if (error) throw error;

      resetPasswordForm.reset();
      await supabaseClient.auth.signOut();
      showLogin('¡Contraseña actualizada correctamente! Ya puedes iniciar sesión.');

    } catch (error) {
      console.error('Error al actualizar contraseña:', error);
      if (resetMessage) {
        resetMessage.textContent =
          'No se pudo actualizar la contraseña. Solicita un nuevo enlace de recuperación.';
      }

    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  });
}

// ==================================================
// CERRAR SESIÓN
// ==================================================

async function cerrarSesion() {
  const { error } = await supabaseClient.auth.signOut();

  if (error) {
    notify('No se pudo cerrar la sesión.');
    return;
  }

  limpiarFormulario();

  customerProducts = [];
  adminProducts = [];
  adminOrders = [];
  customerOrders = [];
  mediosPagoDisponibles = [];

  customerCatalog?.replaceChildren();
  customerOrdersList?.replaceChildren();

  carrito.clear();

  const cartModal = document.getElementById('customerCartModal');
  const cartFab = document.getElementById('customerCartFab');
  const cartStyles = document.getElementById('customerCartStyles');

  if (cartModal) cartModal.remove();
  if (cartFab) cartFab.remove();
  if (cartStyles) cartStyles.remove();

  checkoutAbierto = false;
  enviandoPedido = false;

  showLogin('Sesión cerrada correctamente.');
}

document.getElementById('logoutBtn')
  ?.addEventListener('click', cerrarSesion);

document.getElementById('customerLogoutBtn')
  ?.addEventListener('click', cerrarSesion);

// ==================================================
// VISTA PREVIA DE IMAGEN
// ==================================================

function mostrarImagen(url) {
  if (!imagePreview) return;

  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }

  imagePreview.onerror = () => {
    imagePreview.hidden = true;
    if (productMessage) {
      productMessage.textContent = 'No se pudo mostrar la fotografía guardada.';
    }
  };

  imagePreview.onload = () => {
    if (productMessage) productMessage.textContent = '';
  };

  if (url) {
    imagePreview.src = url;
    imagePreview.hidden = false;
  } else {
    imagePreview.removeAttribute('src');
    imagePreview.hidden = true;
  }
}

// ==================================================
// SELECCIONAR FOTOGRAFÍA
// ==================================================

productImage?.addEventListener('change', () => {
  const file = productImage.files[0];

  if (!file) {
    mostrarImagen(currentImageUrl);
    return;
  }

  if (!file.type.startsWith('image/')) {
    productImage.value = '';
    if (productMessage) productMessage.textContent = 'Selecciona una imagen válida.';
    mostrarImagen(currentImageUrl);
    return;
  }

  if (file.size > MAX_IMAGE_SIZE) {
    productImage.value = '';
    if (productMessage) {
      productMessage.textContent = 'La imagen no puede superar los 5 MB.';
    }
    mostrarImagen(currentImageUrl);
    return;
  }

  if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);

  previewObjectUrl = URL.createObjectURL(file);

  if (imagePreview) {
    imagePreview.onerror = () => {
      imagePreview.hidden = true;
      if (productMessage) {
        productMessage.textContent = 'No se pudo mostrar la imagen seleccionada.';
      }
    };

    imagePreview.onload = () => {
      if (productMessage) productMessage.textContent = '';
    };

    imagePreview.src = previewObjectUrl;
    imagePreview.hidden = false;
  }
});

// ==================================================
// SUBIR FOTOGRAFÍA
// ==================================================

async function subirImagen(file) {
  const extensiones = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp'
  };

  const extension =
    extensiones[file.type] ||
    file.name.split('.').pop().toLowerCase() ||
    'jpg';

  const nombreArchivo = `${crypto.randomUUID()}.${extension}`;

  const { error } = await supabaseClient.storage
    .from(BUCKET_NAME)
    .upload(nombreArchivo, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type
    });

  if (error) throw error;

  const { data } = supabaseClient.storage
    .from(BUCKET_NAME)
    .getPublicUrl(nombreArchivo);

  if (!data?.publicUrl) {
    throw new Error('No se pudo obtener la URL de la fotografía.');
  }

  return data.publicUrl;
}

// ==================================================
// LIMPIAR FORMULARIO
// ==================================================

function limpiarFormulario() {
  productForm?.reset();

  const productIdInput = document.getElementById('productId');
  const formTitle = document.getElementById('formTitle');

  if (productIdInput) productIdInput.value = '';
  if (formTitle) formTitle.textContent = 'Registrar producto';
  if (saveProductBtn) saveProductBtn.textContent = 'Guardar producto';

  currentImageUrl = '';
  if (productImage) productImage.value = '';

  mostrarImagen('');
  if (productMessage) productMessage.textContent = '';
}

document.getElementById('cancelEditBtn')
  ?.addEventListener('click', limpiarFormulario);

// ==================================================
// GUARDAR O ACTUALIZAR PRODUCTO
// ==================================================

productForm?.addEventListener('submit', async (event) => {
  event.preventDefault();

  if (saveProductBtn) saveProductBtn.disabled = true;
  if (productMessage) productMessage.textContent = 'Guardando producto...';

  try {
    const id = document.getElementById('productId').value;
    const file = productImage.files[0];

    const product = {
      name: document.getElementById('productName').value.trim(),
      category: document.getElementById('productCategory').value.trim(),
      description: document.getElementById('productDescription').value.trim(),
      purchase_price: Number(
        document.getElementById('purchasePrice').value
      ),
      sale_price: Number(
        document.getElementById('salePrice').value
      ),
      stock: Number(
        document.getElementById('productStock').value
      ),
      image_url: currentImageUrl || null
    };

    if (
      !product.name ||
      !product.category ||
      !Number.isFinite(product.purchase_price) ||
      !Number.isFinite(product.sale_price) ||
      !Number.isInteger(product.stock) ||
      product.purchase_price < 0 ||
      product.sale_price < 0 ||
      product.stock < 0
    ) {
      if (productMessage) productMessage.textContent = 'Revisa los datos del producto.';
      return;
    }

    if (file) {
      if (!file.type.startsWith('image/') || file.size > MAX_IMAGE_SIZE) {
        if (productMessage) {
          productMessage.textContent = 'La imagen debe ser válida y no superar los 5 MB.';
        }
        return;
      }

      if (productMessage) productMessage.textContent = 'Subiendo fotografía...';
      product.image_url = await subirImagen(file);
    }

    if (productMessage) productMessage.textContent = 'Guardando información...';

    let result;

    if (id) {
      result = await supabaseClient.rpc('admin_editar_producto', {
        p_id: id,
        p_name: product.name,
        p_category: product.category,
        p_description: product.description || null,
        p_purchase_price: product.purchase_price,
        p_sale_price: product.sale_price,
        p_stock: product.stock,
        p_image_url: product.image_url
      });
    } else {
      result = await supabaseClient.rpc('admin_crear_producto', {
        p_name: product.name,
        p_category: product.category,
        p_description: product.description || null,
        p_purchase_price: product.purchase_price,
        p_sale_price: product.sale_price,
        p_stock: product.stock,
        p_image_url: product.image_url
      });
    }

    if (result.error) throw result.error;

    notify(
      id
        ? 'Producto actualizado correctamente'
        : 'Producto agregado correctamente'
    );

    limpiarFormulario();
    await cargarProductos();
    mostrarVistaAdmin('products');

  } catch (error) {
    console.error('Error guardando producto:', error);
    if (productMessage) productMessage.textContent = 'Error: ' + error.message;

  } finally {
    if (saveProductBtn) saveProductBtn.disabled = false;
  }
});

// ==================================================
// CREAR TARJETA DE PRODUCTO ADMINISTRATIVO
// ==================================================

function crearTarjeta(product) {
  const card = document.createElement('article');
  card.className = 'product-card';

  if (product.image_url) {
    const image = document.createElement('img');

    image.className = 'product-photo';
    image.alt = product.name;
    image.loading = 'lazy';
    image.decoding = 'async';

    image.onerror = () => {
      image.hidden = true;
    };

    image.src = product.image_url;
    card.appendChild(image);
  }

  const name = document.createElement('strong');
  name.textContent = product.name;

  const category = document.createElement('p');
  category.textContent =
    'Categoría: ' + (product.category || 'Sin categoría');

  const price = document.createElement('p');
  price.textContent = 'Venta: ' + money(product.sale_price);

  const cost = document.createElement('p');
  cost.textContent = 'Compra: ' + money(product.purchase_price);

  const stock = document.createElement('p');
  stock.textContent = 'Existencias: ' + product.stock;

  const editButton = document.createElement('button');
  editButton.type = 'button';
  editButton.className = 'secondary-btn';
  editButton.textContent = 'Editar';
  editButton.addEventListener('click', () => editarProducto(product));

  const deleteButton = document.createElement('button');
  deleteButton.type = 'button';
  deleteButton.className = 'secondary-btn';
  deleteButton.textContent = 'Desactivar';
  deleteButton.addEventListener('click', () => desactivarProducto(product));

  card.append(
    name,
    category,
    price,
    cost,
    stock,
    editButton,
    deleteButton
  );

  return card;
}

// ==================================================
// CATEGORÍAS DEL INVENTARIO ADMINISTRATIVO
// ==================================================

function cargarCategoriasAdmin() {
  const container = document.getElementById('adminCategoryTabs');
  if (!container) return;

  const categorias = [
    ...new Set(
      adminProducts
        .map(product => product.category)
        .filter(category => category && category.trim())
    )
  ].sort((a, b) => a.localeCompare(b, 'es'));

  container.replaceChildren();

  const todas = document.createElement('button');
  todas.type = 'button';
  todas.className = 'category-tab';
  todas.textContent = 'Todos';
  todas.dataset.category = '';

  todas.addEventListener('click', () => {
    selectedAdminCategory = '';
    mostrarProductosAdmin();
  });

  container.appendChild(todas);

  categorias.forEach(category => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'category-tab';
    button.textContent = category;
    button.dataset.category = category;

    button.addEventListener('click', () => {
      selectedAdminCategory = category;
      mostrarProductosAdmin();
    });

    container.appendChild(button);
  });

  if (!categorias.includes(selectedAdminCategory)) {
    selectedAdminCategory = '';
  }
}

// ==================================================
// MOSTRAR PRODUCTOS ADMINISTRATIVOS
// ==================================================

function mostrarProductosAdmin() {
  if (!productList) return;
  productList.replaceChildren();

  document.querySelectorAll('#adminCategoryTabs button')
    .forEach(button => {
      button.classList.toggle(
        'active',
        button.dataset.category === selectedAdminCategory
      );
    });

  const filtrados = adminProducts.filter(product => {
    return !selectedAdminCategory ||
      product.category === selectedAdminCategory;
  });

  const message = document.getElementById('adminProductsMessage');
  if (message) message.textContent = `${filtrados.length} producto(s)`;

  if (!filtrados.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = selectedAdminCategory
      ? 'No hay productos en esta categoría.'
      : 'Todavía no tienes productos registrados.';

    productList.appendChild(empty);
    return;
  }

  filtrados.forEach(product => {
    productList.appendChild(crearTarjeta(product));
  });
}

// ==================================================
// CONSULTAR INVENTARIO ADMINISTRATIVO
// ==================================================

async function cargarProductos() {
  if (!productList) return;
  productList.textContent = 'Cargando productos...';

  const { data, error } = await supabaseClient
    .rpc('admin_obtener_productos');

  if (error) {
    productList.textContent =
      'Error al cargar el inventario: ' + error.message;

    console.error('Error en admin_obtener_productos:', error);
    return;
  }

  adminProducts = (data || []).sort((a, b) => {
    return new Date(b.created_at || 0) -
      new Date(a.created_at || 0);
  });

  const productCountEl = document.getElementById('productCount');
  if (productCountEl) productCountEl.textContent = adminProducts.length;

  cargarCategoriasAdmin();
  mostrarProductosAdmin();
}

// ==================================================
// CARGAR DIRECTORIO DE CLIENTES
// ==================================================

async function cargarClientes() {
  const lista = document.getElementById('adminCustomersList');
  if (!lista) return;

  lista.textContent = 'Cargando clientes...';

  try {
    const { data, error } = await supabaseClient
      .from('customers')
      .select(`
        id,
        user_id,
        full_name,
        cedula,
        phone,
        email,
        address,
        barrio,
        city,
        notes,
        created_at
      `)
      .order('created_at', { ascending: false });

    if (error) {
      lista.textContent = 'Error: ' + error.message;
      return;
    }

    adminCustomers = data || [];
    mostrarClientesAdmin();

  } catch (error) {
    console.error('ERROR GENERAL CLIENTES:', error);
    lista.textContent = 'Error inesperado: ' + error.message;
  }
}

// ==================================================
// PROTEGER TEXTO HTML
// ==================================================

function escapeHTML(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, caracter => {
    const entidades = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    };

    return entidades[caracter];
  });
}

// ==================================================
// MOSTRAR LISTADO DE CLIENTES
// ==================================================

function mostrarClientesAdmin() {
  const lista = document.getElementById('adminCustomersList');
  if (!lista) return;

  const busqueda = (
    document.getElementById('adminCustomerSearch')?.value || ''
  ).trim().toLowerCase();

  const filtrados = adminCustomers.filter(cliente => {
    return [
      cliente.full_name,
      cliente.cedula,
      cliente.phone,
      cliente.email
    ].some(valor =>
      String(valor || '').toLowerCase().includes(busqueda)
    );
  });

  if (!filtrados.length) {
    lista.innerHTML = `
      <p class="muted">
        ${busqueda
          ? 'No se encontraron clientes.'
          : 'Todavía no hay clientes registrados.'}
      </p>
    `;
    return;
  }

  lista.innerHTML = filtrados.map(cliente => `
    <article class="admin-customer-card">
      <div>
        <h3>${escapeHTML(cliente.full_name)}</h3>
        <p>${escapeHTML(cliente.phone || 'Sin teléfono')}</p>
        <small>${escapeHTML(cliente.email || 'Sin correo')}</small>
      </div>

      <button
        type="button"
        class="btn-secondary"
        data-customer-detail="${escapeHTML(cliente.id)}"
      >
        Ver ficha
      </button>
    </article>
  `).join('');
}

// ==================================================
// BUSCADOR DE CLIENTES
// ==================================================

document
  .getElementById('adminCustomerSearch')
  ?.addEventListener('input', mostrarClientesAdmin);

// ==================================================
// EDITAR PRODUCTO
// ==================================================

function editarProducto(product) {
  const productIdInput = document.getElementById('productId');
  const formTitle = document.getElementById('formTitle');

  if (productIdInput) productIdInput.value = product.id;
  document.getElementById('productName').value = product.name;
  document.getElementById('productCategory').value = product.category || '';
  document.getElementById('productDescription').value = product.description || '';
  document.getElementById('purchasePrice').value = product.purchase_price;
  document.getElementById('salePrice').value = product.sale_price;
  document.getElementById('productStock').value = product.stock;

  currentImageUrl = product.image_url || '';
  if (productImage) productImage.value = '';

  mostrarImagen(currentImageUrl);

  if (formTitle) formTitle.textContent = 'Editar producto';
  if (saveProductBtn) saveProductBtn.textContent = 'Actualizar producto';

  mostrarVistaAdmin('register');
}

// ==================================================
// DESACTIVAR PRODUCTO
// ==================================================

async function desactivarProducto(product) {
  if (!confirm('¿Deseas desactivar este producto?')) return;

  const { error } = await supabaseClient.rpc(
    'admin_desactivar_producto',
    { p_id: product.id }
  );

  if (error) {
    console.error('Error desactivando producto:', error);
    notify('Error: ' + error.message);
    return;
  }

  notify('Producto desactivado');
  await cargarProductos();
}

// ==================================================
// ACTUALIZAR INVENTARIO
// ==================================================

document.getElementById('refreshProductsBtn')
  ?.addEventListener('click', cargarProductos);

// ==================================================
// ADMINISTRACIÓN DE PEDIDOS
// ==================================================

async function cargarPedidos() {
  if (cargandoPedidos) return;

  const ordersList = document.getElementById('ordersList');
  const ordersMessage = document.getElementById('ordersMessage');
  const ordersCount = document.getElementById('ordersCount');

  if (!ordersList || !ordersMessage || !ordersCount) {
    console.error('No se encontraron los elementos HTML de pedidos.');
    return;
  }

  cargandoPedidos = true;

  ordersMessage.textContent = 'Consultando pedidos...';
  ordersList.replaceChildren();
  ordersCount.textContent = '...';

  try {
    const { data, error } = await supabaseClient
      .from('sales')
      .select(`
        id,
        sale_date,
        total,
        payment_type,
        payment_mode,
        payment_method_id,
        status,
        notes,

        customers!sales_customer_id_fkey (
          full_name,
          phone,
          email,
          address,
          city,
          barrio
        ),

        sale_items!sale_items_sale_id_fkey (
          id,
          product_name,
          quantity,
          unit_price,
          subtotal
        ),

        sale_payment_proofs!sale_payment_proofs_sale_id_fkey (
          id,
          proof_path,
          status,
          admin_observations,
          created_at
        )
      `)
      .order('sale_date', { ascending: false });

    if (error) throw error;

    adminOrders = data || [];
    mostrarPedidosAdmin();

    ordersMessage.textContent = adminOrders.length
      ? 'Pedidos consultados correctamente.'
      : 'Todavía no tienes pedidos registrados.';

  } catch (error) {
    console.error('Error consultando pedidos:', error);

    ordersMessage.textContent =
      'No se pudieron cargar los pedidos: ' + error.message;

    const errorElement = document.createElement('p');
    errorElement.className = 'empty';
    errorElement.textContent =
      'Revisa la conexión o los permisos de consulta de pedidos.';

    ordersList.appendChild(errorElement);

  } finally {
    cargandoPedidos = false;
  }
}

// ==================================================
// MOSTRAR PEDIDOS ADMINISTRATIVOS
// ==================================================

function mostrarPedidosAdmin() {
  const ordersList = document.getElementById('ordersList');
  const ordersCount = document.getElementById('ordersCount');
  const ordersFilter = document.getElementById('ordersFilter');

  if (!ordersList || !ordersCount || !ordersFilter) return;

  const filtro = ordersFilter.value;

  const pedidosFiltrados = adminOrders.filter(order => {
    return !filtro || order.status === filtro;
  });

  ordersCount.textContent = pedidosFiltrados.length;
  ordersList.replaceChildren();

  if (!pedidosFiltrados.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';

    empty.textContent = filtro
      ? 'No hay pedidos con este estado.'
      : 'Todavía no tienes pedidos registrados.';

    ordersList.appendChild(empty);
    return;
  }

  pedidosFiltrados.forEach(order => {
    ordersList.appendChild(crearTarjetaPedido(order));
  });
}

// ==================================================
// CREAR TARJETA DE PEDIDO ADMINISTRATIVO
// ==================================================

function crearTarjetaPedido(order) {
  const card = document.createElement('article');
  card.className = 'product-card order-card';

  const customer = Array.isArray(order.customers)
    ? order.customers[0]
    : order.customers;

  const items = Array.isArray(order.sale_items)
    ? order.sale_items
    : [];

  const title = document.createElement('h3');
  title.textContent =
    'Pedido #' + String(order.id).slice(0, 8);

  const status = document.createElement('p');
  status.className = 'order-status';
  status.textContent =
    'Estado: ' +
    (etiquetasEstadoPedido[order.status] || order.status);

  const date = document.createElement('p');
  date.textContent = 'Fecha: ' + formatoFecha(order.sale_date);

  const customerTitle = document.createElement('strong');
  customerTitle.textContent = 'Información del cliente';

  const customerNameText = document.createElement('p');
  customerNameText.textContent =
    'Nombre: ' + (customer?.full_name || 'Cliente no disponible');

  const phone = document.createElement('p');
  phone.textContent =
    'Teléfono: ' + (customer?.phone || 'No registrado');

  const email = document.createElement('p');
  email.textContent =
    'Correo: ' + (customer?.email || 'No registrado');

  const address = document.createElement('p');

  const addressParts = [
    customer?.address,
    customer?.barrio,
    customer?.city
  ].filter(Boolean);

  address.textContent = 'Dirección: ' +
    (addressParts.length
      ? addressParts.join(', ')
      : 'No registrada');

  const productsTitle = document.createElement('strong');
  productsTitle.textContent = 'Productos del pedido';

  const itemsContainer = document.createElement('div');
  itemsContainer.className = 'order-items';

  if (!items.length) {
    const noItems = document.createElement('p');
    noItems.textContent =
      'No hay productos asociados a este pedido.';

    itemsContainer.appendChild(noItems);
  }

  items.forEach(item => {
    const itemRow = document.createElement('p');

    const itemName = item.product_name || 'Producto';
    const quantity = Number(item.quantity) || 0;
    const unitPrice = Number(item.unit_price) || 0;
    const subtotal =
      Number(item.subtotal) || quantity * unitPrice;

    itemRow.textContent =
      `${itemName} · Cantidad: ${quantity} · ` +
      `${money(unitPrice)} c/u · Subtotal: ${money(subtotal)}`;

    itemsContainer.appendChild(itemRow);
  });

  const payment = document.createElement('p');
  payment.textContent =
    'Tipo de pago: ' +
    (order.payment_type || 'Pendiente de definir');

  const total = document.createElement('strong');
  total.textContent = 'Total del pedido: ' + money(order.total);

  card.append(
    title,
    status,
    date,
    customerTitle,
    customerNameText,
    phone,
    email,
    address,
    productsTitle,
    itemsContainer,
    payment,
    total
  );

  const paymentMode = document.createElement('p');

  if (order.payment_type === 'contado') {
    paymentMode.textContent =
      'Modalidad: ' +
      (order.payment_mode === 'transferencia'
        ? 'Transferencia o consignación'
        : order.payment_mode === 'contra_entrega'
          ? 'Pago contra entrega'
          : 'No especificada');

    card.appendChild(paymentMode);
  }

  if (
    order.payment_type === 'contado' &&
    order.payment_mode === 'transferencia'
  ) {
    const proofData = order.sale_payment_proofs;
    const proof = Array.isArray(proofData)
      ? proofData[0] || null
      : proofData || null;

    const proofTitle = document.createElement('strong');
    proofTitle.textContent = 'Comprobante de pago';
    card.appendChild(proofTitle);

    const proofStatus = document.createElement('p');
    const proofLabels = {
      pending: 'Pendiente de revisión',
      approved: 'Aprobado',
      rejected: 'Rechazado'
    };

    proofStatus.textContent = proof
      ? 'Estado: ' + (proofLabels[proof.status] || proof.status)
      : 'No se encontró el comprobante.';

    card.appendChild(proofStatus);

    if (proof?.admin_observations) {
      const observations = document.createElement('p');
      observations.textContent =
        'Observaciones: ' + proof.admin_observations;
      card.appendChild(observations);
    }

    if (proof?.proof_path) {
      const viewButton = document.createElement('button');

      viewButton.type = 'button';
      viewButton.className = 'secondary-btn';
      viewButton.textContent = 'Ver comprobante';

      viewButton.addEventListener('click', async () => {
        viewButton.disabled = true;
        viewButton.textContent = 'Abriendo comprobante...';

        try {
          const { data, error } = await supabaseClient
            .storage
            .from('comprobantes_compras')
            .createSignedUrl(proof.proof_path, 60);

          if (error) throw error;

          if (!data?.signedUrl) {
            throw new Error('No se pudo generar el enlace.');
          }

          window.open(data.signedUrl, '_blank');

        } catch (error) {
          console.error('Error abriendo comprobante:', error);
          notify('No se pudo abrir el comprobante: ' + error.message);

        } finally {
          viewButton.disabled = false;
          viewButton.textContent = 'Ver comprobante';
        }
      });

      card.appendChild(viewButton);

      if (proof.status === 'pending') {
        const actions = document.createElement('div');
        actions.className = 'checkout-actions';

        const approveButton = document.createElement('button');
        approveButton.type = 'button';
        approveButton.className = 'primary-btn';
        approveButton.textContent = 'Aprobar comprobante';

        approveButton.addEventListener('click', async () => {
          if (!confirm('¿Confirmas que el comprobante de este pedido es válido?')) {
            return;
          }

          approveButton.disabled = true;
          approveButton.textContent = 'Aprobando...';

          try {
            const { error } = await supabaseClient.rpc(
              'admin_aprobar_comprobante_compra',
              {
                p_sale_id: order.id,
                p_observaciones: null
              }
            );

            if (error) throw error;

            notify('Comprobante aprobado correctamente.');
            await cargarPedidos();

          } catch (error) {
            console.error('Error aprobando comprobante:', error);
            notify('No se pudo aprobar: ' + error.message);
            approveButton.disabled = false;
            approveButton.textContent = 'Aprobar comprobante';
          }
        });

        const rejectButton = document.createElement('button');
        rejectButton.type = 'button';
        rejectButton.className = 'secondary-btn';
        rejectButton.textContent = 'Rechazar comprobante';

        rejectButton.addEventListener('click', async () => {
          const observaciones = prompt(
            'Indica el motivo del rechazo del comprobante:'
          );

          if (!observaciones || !observaciones.trim()) {
            notify('Debes indicar el motivo del rechazo.');
            return;
          }

          rejectButton.disabled = true;
          rejectButton.textContent = 'Rechazando...';

          try {
            const { error } = await supabaseClient.rpc(
              'admin_rechazar_comprobante_compra',
              {
                p_sale_id: order.id,
                p_observaciones: observaciones.trim()
              }
            );

            if (error) throw error;

            notify('Comprobante rechazado.');
            await cargarPedidos();

          } catch (error) {
            console.error('Error rechazando comprobante:', error);
            notify('No se pudo rechazar: ' + error.message);
            rejectButton.disabled = false;
            rejectButton.textContent = 'Rechazar comprobante';
          }
        });

        actions.append(approveButton, rejectButton);
        card.appendChild(actions);
      }
    }
  }

  if (order.notes) {
    const notes = document.createElement('p');
    notes.textContent = 'Observaciones: ' + order.notes;
    card.appendChild(notes);
  }

  const nextStates = siguientesEstadosPedido[order.status] || [];

  if (nextStates.length) {
    const actionContainer = document.createElement('div');
    actionContainer.className = 'order-actions';

    const select = document.createElement('select');
    select.className = 'order-status-select';
    select.setAttribute('aria-label', 'Nuevo estado del pedido');

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Selecciona el siguiente estado';

    select.appendChild(placeholder);

    nextStates.forEach(nextStatus => {
      const option = document.createElement('option');
      option.value = nextStatus;
      option.textContent = etiquetasEstadoPedido[nextStatus];
      select.appendChild(option);
    });

    const updateButton = document.createElement('button');
    updateButton.type = 'button';
    updateButton.className = 'secondary-btn';
    updateButton.textContent = 'Actualizar estado';

    updateButton.addEventListener('click', async () => {
      if (!select.value) {
        notify('Selecciona el nuevo estado del pedido.');
        return;
      }

      await actualizarEstadoPedido(
        order.id,
        select.value,
        updateButton
      );
    });

    actionContainer.append(select, updateButton);
    card.appendChild(actionContainer);
  }

  if (
    ['pending', 'confirmed', 'preparing'].includes(order.status)
  ) {
    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.className = 'secondary-btn';
    cancelButton.textContent = 'Cancelar pedido';

    cancelButton.addEventListener('click', async () => {
      const accepted = confirm(
        '¿Deseas cancelar este pedido?\n\n' +
        'Esta acción devolverá al inventario las unidades ' +
        'de los productos del pedido.\n\n' +
        'El pedido quedará marcado como cancelado y no podrá reactivarse.'
      );

      if (!accepted) return;

      await actualizarEstadoPedido(
        order.id,
        'cancelled',
        cancelButton
      );
    });

    card.appendChild(cancelButton);
  }

  return card;
}

// ==================================================
// ACTUALIZAR ESTADO DEL PEDIDO
// ==================================================

async function actualizarEstadoPedido(saleId, nuevoEstado, button) {
  if (procesandoPedido) return;

  procesandoPedido = true;

  if (button) {
    button.disabled = true;
    button.textContent = 'Procesando...';
  }

  try {
    const { error } = await supabaseClient.rpc(
      'admin_actualizar_estado_pedido',
      {
        p_sale_id: saleId,
        p_estado: nuevoEstado
      }
    );

    if (error) throw error;

    notify(
      nuevoEstado === 'cancelled'
        ? 'Pedido cancelado. Inventario actualizado.'
        : 'Estado del pedido actualizado.'
    );

    await cargarPedidos();

    if (nuevoEstado === 'cancelled') {
      await cargarProductos();
    }

  } catch (error) {
    console.error('Error actualizando pedido:', error);

    notify('No se pudo actualizar el pedido: ' + error.message);

    if (button) {
      button.disabled = false;
      button.textContent =
        nuevoEstado === 'cancelled'
          ? 'Cancelar pedido'
          : 'Actualizar estado';
    }

  } finally {
    procesandoPedido = false;
  }
}

// ==================================================
// ACTUALIZAR Y FILTRAR PEDIDOS ADMINISTRATIVOS
// ==================================================

document.getElementById('refreshOrdersBtn')
  ?.addEventListener('click', cargarPedidos);

document.getElementById('ordersFilter')
  ?.addEventListener('change', mostrarPedidosAdmin);

// ==================================================
// PEDIDOS DEL CLIENTE
// ==================================================

async function cargarPedidosCliente() {
  if (cargandoPedidosCliente) return;

  cargandoPedidosCliente = true;

  if (customerOrdersMessage) {
    customerOrdersMessage.textContent = 'Consultando tus pedidos...';
  }
  if (customerOrdersCount) customerOrdersCount.textContent = 'Consultando...';
  customerOrdersList?.replaceChildren();

  try {
    const { data: userData, error: userError } =
      await supabaseClient.auth.getUser();

    if (userError) throw userError;

    const user = userData.user;

    if (!user) {
      throw new Error(
        'Tu sesión no está activa. Inicia sesión nuevamente.'
      );
    }

    const { data: customer, error: customerError } =
      await supabaseClient
        .from('customers')
        .select('id')
        .eq('user_id', user.id)
        .single();

    if (customerError) {
      if (customerError.code === 'PGRST116') {
        throw new Error(
          'No encontramos tu registro de cliente. Contacta al administrador.'
        );
      }

      throw customerError;
    }

    if (!customer) {
      throw new Error(
        'No encontramos tu información de cliente.'
      );
    }

    const { data, error } = await supabaseClient
      .from('sales')
      .select(`
        id,
        sale_date,
        total,
        payment_type,
        payment_mode,
        payment_method_id,
        status,
        delivered_at,
        repayment_frequency,
        sale_items!sale_items_sale_id_fkey (
          id,
          product_name,
          quantity,
          unit_price,
          subtotal
        ),
        sale_payment_proofs (
          id,
          proof_path,
          status,
          admin_observations,
          created_at
        )
      `)
      .eq('customer_id', customer.id)
      .order('sale_date', { ascending: false });

    if (error) throw error;

    customerOrders = data || [];

    mostrarPedidosCliente();

    if (customerOrdersMessage) {
      customerOrdersMessage.textContent =
        customerOrders.length
          ? 'Tus pedidos están actualizados.'
          : 'Todavía no has realizado pedidos.';
    }

  } catch (error) {
    console.error(
      'Error consultando pedidos del cliente:',
      error
    );

    customerOrders = [];

    if (customerOrdersCount) customerOrdersCount.textContent = '0 pedidos';

    if (customerOrdersMessage) {
      customerOrdersMessage.textContent =
        error.message || 'No se pudieron consultar tus pedidos.';
    }

    customerOrdersList?.replaceChildren();

    if (customerOrdersList) {
      const message = document.createElement('p');
      message.className = 'customer-empty';
      message.textContent =
        'No fue posible cargar tus pedidos. Intenta nuevamente.';

      customerOrdersList.appendChild(message);
    }

  } finally {
    cargandoPedidosCliente = false;
  }
}

// ==================================================
// MOSTRAR LOS PEDIDOS DEL CLIENTE
// ==================================================

function mostrarPedidosCliente() {
  if (!customerOrdersList) return;
  customerOrdersList.replaceChildren();

  if (customerOrdersCount) {
    customerOrdersCount.textContent = `${customerOrders.length} pedido(s)`;
  }

  if (!customerOrders.length) {
    const empty = document.createElement('p');
    empty.className = 'customer-empty';

    empty.textContent =
      'Todavía no tienes pedidos. Cuando realices una compra, podrás consultar aquí su estado.';

    customerOrdersList.appendChild(empty);
    return;
  }

  customerOrders.forEach(order => {
    customerOrdersList.appendChild(
      crearTarjetaPedidoCliente(order)
    );
  });
}

// ==================================================
// CRÉDITOS DEL CLIENTE Y CONSULTA DESDE ADMIN
// ==================================================

async function cargarCreditosCliente(targetCustomerId = null, targetContainerId = null) {
  if (cargandoCreditosCliente) return;

  const contenedor = targetContainerId
    ? document.getElementById(targetContainerId)
    : customerCreditsContent;

  if (!contenedor) return;

  cargandoCreditosCliente = true;
  contenedor.textContent = 'Consultando información de créditos...';

  try {
    let customerId = targetCustomerId;
    let authUserId = null;

    const { data: userData, error: userError } =
      await supabaseClient.auth.getUser();

    if (userError) throw userError;

    const user = userData.user;
    if (!user) {
      throw new Error('Tu sesión no está activa. Inicia sesión nuevamente.');
    }

    authUserId = user.id;

    if (!customerId) {
      const { data: customer, error: customerError } =
        await supabaseClient
          .from('customers')
          .select('id')
          .eq('user_id', user.id)
          .single();

      if (customerError) throw customerError;
      customerId = customer.id;
    }

    const { data: account, error: accountError } =
      await supabaseClient
        .from('credit_accounts')
        .select('approved_limit, used_balance, available_balance, account_status, total_verified_payments')
        .eq('customer_id', customerId)
        .maybeSingle();

    if (accountError) throw accountError;

    const { data: creditos, error: creditosError } =
      await supabaseClient
        .from('credits')
        .select(`
          id,
          principal,
          interest_rate,
          interest_amount,
          total_amount,
          paid_amount,
          status,
          created_at,
          repayment_frequency,
          installment_count,
          installments (
            id,
            installment_number,
            due_date,
            amount,
            paid_amount,
            status
          )
        `)
        .eq('customer_id', customerId)
        .order('created_at', { ascending: false });

    if (creditosError) throw creditosError;

    // Si es la vista propia del cliente, actualizamos indicadores y solicitud
    if (!targetCustomerId) {
      const elementoDisponible = document.getElementById('customerCreditAvailable');
      const elementoTotal = document.getElementById('customerCreditTotal');
      const elementoPorcentaje = document.getElementById('customerCreditPercentage');
      const elementoBarra = document.getElementById('customerCreditProgress');
      const elementoEstado = document.getElementById('customerCreditStatus');

      const total = Number(account?.approved_limit || 0);
      const disponible = Number(account?.available_balance || 0);
      const porcentaje = total > 0
        ? Math.max(0, Math.min(100, (disponible / total) * 100))
        : 0;

      if (elementoDisponible && elementoTotal &&
          elementoPorcentaje && elementoBarra && elementoEstado) {
        elementoDisponible.textContent = money(disponible);
        elementoTotal.textContent = money(total);
        elementoPorcentaje.textContent = `${Math.round(porcentaje)}%`;
        elementoBarra.style.width = `${porcentaje}%`;

        const intensidad = 1 - (porcentaje / 100);
        const dorado = { r: 214, g: 173, b: 85 };
        const rojo = { r: 220, g: 53, b: 53 };

        const r = Math.round(dorado.r + (rojo.r - dorado.r) * intensidad);
        const g = Math.round(dorado.g + (rojo.g - dorado.g) * intensidad);
        const b = Math.round(dorado.b + (rojo.b - dorado.b) * intensidad);

        elementoBarra.style.backgroundColor = `rgb(${r}, ${g}, ${b})`;
        elementoEstado.textContent = total > 0
          ? `${Math.round(porcentaje)}% de tu cupo disponible`
          : 'Aún no tienes un cupo aprobado.';
      }

      const { data: applications, error: applicationsError } =
        await supabaseClient
          .from('credit_applications')
          .select('requested_limit, status, admin_observations, created_at')
          .eq('customer_id', customerId)
          .order('created_at', { ascending: false })
          .limit(1);

      if (applicationsError) throw applicationsError;

      const solicitud = applications?.[0] || null;

      let contenido = '';

      if (account) {
        contenido += `
          <div class="customer-detail-section">
            <h3>Mi cupo de crédito</h3>
            <p>Cupo aprobado: <strong>${money(account.approved_limit)}</strong></p>
            <p>Crédito utilizado: <strong>${money(account.used_balance)}</strong></p>
            <p>Saldo disponible: <strong>${money(account.available_balance)}</strong></p>
            <p>Estado de la cuenta: <strong>${escapeHTML(account.account_status)}</strong></p>
          </div>
        `;
      } else {
        contenido += `
          <div class="customer-detail-section">
            <h3>Mi cupo de crédito</h3>
            <p>Aún no tienes una cuenta de crédito aprobada.</p>
          </div>
        `;
      }

      if (solicitud) {
        const estados = {
          pending: 'Pendiente de revisión',
          approved: 'Aprobada',
          rejected: 'Rechazada',
          correction_required: 'Requiere correcciones'
        };

        contenido += `
          <div class="customer-detail-section">
            <h3>Mi solicitud</h3>
            <p>Cupo solicitado: <strong>${money(solicitud.requested_limit)}</strong></p>
            <p>Estado: <strong>${escapeHTML(estados[solicitud.status] || solicitud.status)}</strong></p>
            ${
              solicitud.admin_observations
                ? `<p>Observaciones: ${escapeHTML(solicitud.admin_observations)}</p>`
                : ''
            }
          </div>
        `;
      } else {
        contenido += `
          <div class="customer-detail-section">
            <h3>Solicitar crédito</h3>
            <p>Solicita tu cupo inicial de <strong>${money(100000)}</strong>.</p>

            <form id="creditApplicationForm" class="metric">

              <label for="creditDocumentFront">Cédula - parte frontal</label>
              <input
                type="file"
                id="creditDocumentFront"
                accept="image/jpeg,image/png,image/webp"
                required
              >

              <label for="creditDocumentBack">Cédula - parte posterior</label>
              <input
                type="file"
                id="creditDocumentBack"
                accept="image/jpeg,image/png,image/webp"
                required
              >

              <label for="creditDocumentSelfie">Foto tipo selfie</label>
              <input
                type="file"
                id="creditDocumentSelfie"
                accept="image/jpeg,image/png,image/webp"
                required
              >

              <p class="muted">
                Formatos permitidos: JPG, PNG y WEBP. Tamaño máximo: 5 MB por imagen.
              </p>

              <button type="submit" class="primary-btn">
                Enviar solicitud de crédito
              </button>

              <p id="creditApplicationMessage" class="message" aria-live="polite"></p>
            </form>
          </div>
        `;
      }

      contenedor.innerHTML = contenido;

      const creditForm = document.getElementById('creditApplicationForm');

      if (creditForm) {
        creditForm.addEventListener('submit', async event => {
          event.preventDefault();

          const message = document.getElementById('creditApplicationMessage');
          const button = creditForm.querySelector('button[type="submit"]');

          const files = [
            { input: 'creditDocumentFront', column: 'document_front_path' },
            { input: 'creditDocumentBack', column: 'document_back_path' },
            { input: 'creditDocumentSelfie', column: 'selfie_path' }
          ];

          const imagenes = files.map(item => ({
            ...item,
            file: document.getElementById(item.input).files[0]
          }));

          const tiposPermitidos = [
            'image/jpeg',
            'image/png',
            'image/webp'
          ];

          for (const imagen of imagenes) {
            if (!imagen.file) {
              message.textContent = 'Debes seleccionar las tres fotografías.';
              return;
            }

            if (!tiposPermitidos.includes(imagen.file.type)) {
              message.textContent = 'Solo se permiten imágenes JPG, PNG o WEBP.';
              return;
            }

            if (imagen.file.size > 5 * 1024 * 1024) {
              message.textContent = 'Cada imagen debe pesar máximo 5 MB.';
              return;
            }
          }

          if (button) button.disabled = true;
          if (message) message.textContent = 'Subiendo documentos y enviando solicitud...';

          try {
            const rutas = {};

            for (const imagen of imagenes) {
              const extension = imagen.file.type === 'image/jpeg'
                ? 'jpg'
                : imagen.file.type.split('/')[1];

              const ruta = `${authUserId}/${crypto.randomUUID()}.${extension}`;

              const { error: uploadError } =
                await supabaseClient.storage
                  .from('documentos_credito')
                  .upload(ruta, imagen.file, {
                    cacheControl: '3600',
                    upsert: false,
                    contentType: imagen.file.type
                  });

              if (uploadError) throw uploadError;

              rutas[imagen.column] = ruta;
            }

            const { error: insertError } =
              await supabaseClient
                .from('credit_applications')
                .insert({
                  customer_id: customerId,
                  requested_limit: 100000,
                  status: 'pending',
                  document_front_path: rutas.document_front_path,
                  document_back_path: rutas.document_back_path,
                  selfie_path: rutas.selfie_path
                });

            if (insertError) throw insertError;

            contenedor.innerHTML = `
              <div class="customer-detail-section">
                <h3>Solicitud enviada</h3>
                <p>Tu solicitud de crédito por ${money(100000)} fue enviada correctamente.</p>
                <p>Estado: <strong>Pendiente de revisión</strong></p>
                <p>Te informaremos cuando sea revisada por el administrador.</p>
              </div>
            `;

          } catch (error) {
            console.error('ERROR AL ENVIAR SOLICITUD DE CRÉDITO:', error);
            if (message) {
              message.textContent =
                error.message || 'No fue posible enviar tu solicitud. Intenta nuevamente.';
            }
            if (button) button.disabled = false;
          }
        });
      }

      return;
    }

    // Vista detallada para el administrador en la ficha del cliente
    const listaCreditos = creditos || [];
    let html = '';

    if (account) {
      html += `
        <div class="customer-credit-summary">
          <div class="customer-credit-metric">
            <span>Cupo aprobado</span>
            <strong>${money(account.approved_limit)}</strong>
          </div>

          <div class="customer-credit-metric">
            <span>Crédito utilizado</span>
            <strong>${money(account.used_balance)}</strong>
          </div>

          <div class="customer-credit-metric">
            <span>Saldo disponible</span>
            <strong>${money(account.available_balance)}</strong>
          </div>

          <div class="customer-credit-metric">
            <span>Pagos verificados</span>
            <strong>${money(account.total_verified_payments)}</strong>
          </div>

          <p class="muted">
            Estado de la cuenta:
            ${escapeHTML(account.account_status || 'Sin estado')}
          </p>
        </div>
      `;
    } else {
      html += `
        <p class="muted">
          Este cliente todavía no tiene una cuenta de crédito registrada.
        </p>
      `;
    }

    if (!listaCreditos.length) {
      html += `
        <p class="muted">
          No hay créditos registrados para este cliente.
        </p>
      `;
    }

    html += listaCreditos.map(credito => {
      const cuotas = credito.installments || [];
      const saldoCredito =
        Number(credito.total_amount || 0) -
        Number(credito.paid_amount || 0);

      return `
        <article class="customer-credit-card">
          <div class="customer-credit-card-header">
            <strong>Crédito</strong>
            <span>${escapeHTML(credito.status || 'Sin estado')}</span>
          </div>

          <div class="customer-credit-data">
            <p>Fecha: ${escapeHTML(new Date(credito.created_at).toLocaleDateString('es-CO'))}</p>
            <p>Capital: ${money(credito.principal)}</p>
            <p>Intereses: ${money(credito.interest_amount)}</p>
            <p>Total: ${money(credito.total_amount)}</p>
            <p>Pagado: ${money(credito.paid_amount)}</p>
            <p>Saldo pendiente: ${money(saldoCredito)}</p>
            <p>Frecuencia: ${escapeHTML(
              (credito.repayment_frequency || 'No definida').replace(/_/g, ' ')
            )}</p>
            <p>Número de cuotas: ${Number(credito.installment_count) || cuotas.length}</p>
          </div>

          <h4>Cuotas</h4>

          ${
            cuotas.length
              ? `
                <div class="customer-installments">
                  ${cuotas
                    .sort((a, b) =>
                      Number(a.installment_number) - Number(b.installment_number)
                    )
                    .map(cuota => `
                      <div class="customer-installment">
                        <strong>Cuota ${Number(cuota.installment_number) || '-'}</strong>
                        <span>Vence: ${escapeHTML(new Date(cuota.due_date).toLocaleDateString('es-CO'))}</span>
                        <span>Valor: ${money(cuota.amount)}</span>
                        <span>Pagado: ${money(cuota.paid_amount)}</span>
                        <span>Saldo: ${money(
                          Number(cuota.amount || 0) -
                          Number(cuota.paid_amount || 0)
                        )}</span>
                        <span>Estado: ${escapeHTML(cuota.status || 'Sin estado')}</span>
                      </div>
                    `).join('')}
                </div>
              `
              : '<p class="muted">Este crédito no tiene cuotas registradas.</p>'
          }
        </article>
      `;
    }).join('');

    contenedor.innerHTML = html;

  } catch (error) {
    console.error('ERROR AL CARGAR CRÉDITOS:', error);
    contenedor.textContent =
      error.message || 'No fue posible consultar los créditos.';
  } finally {
    cargandoCreditosCliente = false;
  }
}

// ==================================================
// CONFIRMAR RECEPCIÓN DEL PEDIDO
// ==================================================

async function confirmarRecepcionPedido(saleId, button) {
  if (!confirm(
    '¿Confirmas que ya recibiste este pedido?\n\n' +
    'Al confirmar, el pedido quedará registrado como entregado.'
  )) {
    return;
  }

  button.disabled = true;
  button.textContent = 'Confirmando recepción...';

  try {
    const { data, error } = await supabaseClient.rpc(
      'confirmar_entrega_pedido_cliente',
      {
        p_sale_id: saleId
      }
    );

    if (error) throw error;

    if (data !== true) {
      throw new Error(
        'No fue posible confirmar la recepción del pedido.'
      );
    }

    notify('¡Recepción confirmada! Gracias por tu compra.');

    await cargarPedidosCliente();

  } catch (error) {
    console.error('Error confirmando entrega:', error);

    notify('No se pudo confirmar la entrega: ' + error.message);

    button.disabled = false;
    button.textContent = 'Confirmar que recibí mi pedido';
  }
}

// ==================================================
// CREAR TARJETA DE SEGUIMIENTO DEL CLIENTE
// ==================================================

function crearTarjetaPedidoCliente(order) {
  const card = document.createElement('article');
  card.className = 'customer-order-card';

  const title = document.createElement('h3');
  title.textContent =
    'Pedido #' + String(order.id).slice(0, 8);

  const date = document.createElement('p');
  date.textContent =
    'Fecha: ' + formatoFecha(order.sale_date);

  const status = document.createElement('div');
  status.className = 'customer-order-status';

  status.textContent =
    'Estado: ' +
    (etiquetasEstadoPedido[order.status] || 'Estado no disponible');

  const progress = document.createElement('div');
  progress.className = 'customer-order-progress';

  const estados = [
    'pending',
    'confirmed',
    'preparing',
    'shipped',
    'delivered'
  ];

  const nombresEstados = [
    'Pendiente',
    'Confirmado',
    'En preparación',
    'Enviado',
    'Entregado'
  ];

  const currentIndex = estados.indexOf(order.status);

  if (order.status === 'cancelled') {
    const cancelled = document.createElement('p');
    cancelled.className = 'customer-order-cancelled';
    cancelled.textContent = 'Este pedido fue cancelado.';

    progress.appendChild(cancelled);

  } else {
    estados.forEach((state, index) => {
      const step = document.createElement('div');
      step.className = 'customer-order-step';

      if (currentIndex >= index) {
        step.classList.add('completed');
      }

      if (currentIndex === index) {
        step.classList.add('current');
      }

      const circle = document.createElement('span');
      circle.className = 'customer-order-circle';

      circle.textContent =
        currentIndex >= index ? '✓' : String(index + 1);

      const label = document.createElement('small');
      label.textContent = nombresEstados[index];

      step.append(circle, label);
      progress.appendChild(step);
    });
  }

  const productsTitle = document.createElement('strong');
  productsTitle.textContent = 'Productos de tu pedido';

  const itemsContainer = document.createElement('div');
  itemsContainer.className = 'customer-order-items';

  const items = Array.isArray(order.sale_items)
    ? order.sale_items
    : [];

  if (!items.length) {
    const emptyItems = document.createElement('p');
    emptyItems.textContent =
      'No hay productos asociados a este pedido.';

    itemsContainer.appendChild(emptyItems);
  }

  items.forEach(item => {
    const row = document.createElement('p');

    const quantity = Number(item.quantity) || 0;
    const price = Number(item.unit_price) || 0;
    const subtotal =
      Number(item.subtotal) || quantity * price;

    row.textContent =
      `${item.product_name || 'Producto'} · ` +
      `${quantity} unidad(es) · ${money(subtotal)}`;

    itemsContainer.appendChild(row);
  });

  const payment = document.createElement('p');
  payment.textContent =
    'Forma de pago: ' +
    (order.payment_type || 'Pendiente de definir');

  if (order.payment_type === 'contado' && order.payment_mode) {
    payment.textContent +=
      ' · Modalidad: ' +
      (order.payment_mode === 'transferencia'
        ? 'Transferencia o consignación'
        : 'Pago contra entrega');
  }

  if (order.repayment_frequency) {
    payment.textContent +=
      ' · Frecuencia: ' +
      (order.repayment_frequency === 'weekly'
        ? 'Semanal'
        : 'Quincenal');
  }

  const total = document.createElement('strong');
  total.className = 'customer-order-total';
  total.textContent = 'Total: ' + money(order.total);

  card.append(
    title,
    date,
    status,
    progress,
    productsTitle,
    itemsContainer,
    payment,
    total
  );

  // Solo aparece cuando el pedido está enviado.
  // El administrador no puede confirmar la entrega.

  if (order.status === 'shipped') {
    const deliveryButton = document.createElement('button');
    deliveryButton.type = 'button';
    deliveryButton.className = 'customer-delivery-confirm';
    deliveryButton.textContent = 'Confirmar que recibí mi pedido';

    deliveryButton.addEventListener('click', () => {
      confirmarRecepcionPedido(order.id, deliveryButton);
    });

    card.appendChild(deliveryButton);
  }

  if (order.status === 'delivered' && order.delivered_at) {
    const delivered = document.createElement('p');
    delivered.textContent =
      'Recepción confirmada: ' + formatoFecha(order.delivered_at);

    card.appendChild(delivered);
  }

  return card;
}

// ==================================================
// CARRITO FLOTANTE DEL CLIENTE
// ==================================================

function prepararInterfazCarrito() {
  if (document.getElementById('customerCartModal')) {
    const fabExisting = document.getElementById('customerCartFab');
    if (fabExisting) fabExisting.hidden = false;
    return;
  }

  const styles = document.createElement('style');
  styles.id = 'customerCartStyles';

  styles.textContent = `
    #customerCartFab {
      position: fixed !important;
      right: 18px !important;
      bottom: calc(85px + env(safe-area-inset-bottom)) !important;
      z-index: 10000 !important;
    }

    #customerCartFab svg {
      width: 29px;
      height: 29px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `;

  document.head.appendChild(styles);

  const fab = document.createElement('button');
  fab.type = 'button';
  fab.id = 'customerCartFab';
  fab.setAttribute('aria-label', 'Abrir mi carrito');

  fab.innerHTML = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="9" cy="21" r="1"></circle>
      <circle cx="19" cy="21" r="1"></circle>
      <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
    </svg>
    <span id="cartFloatingCount">0</span>
  `;

  document.body.appendChild(fab);

  const modal = document.createElement('div');
  modal.id = 'customerCartModal';
  modal.hidden = true;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', 'Mi carrito de compras');

  modal.innerHTML = `
    <section id="customerCartPanel">
      <header id="customerCartHeader">
        <h2>Mi carrito de compras</h2>
        <button type="button" id="closeCustomerCart" aria-label="Cerrar carrito">×</button>
      </header>

      <div id="cartItems">
        <p class="cart-empty">Todavía no has agregado productos.</p>
      </div>

      <div class="cart-total">
        <span>Total estimado:</span>
        <span id="cartTotal">$0</span>
      </div>

      <button type="button" id="confirmOrderBtn" disabled>
        Continuar al pago
      </button>

      <div id="checkoutArea" hidden>
        <h3>Finalizar compra</h3>
        <p>Selecciona cómo deseas pagar tu pedido.</p>

        <div id="checkoutPaymentOptions">
          <label class="checkout-option">
            <input type="radio" name="checkoutPaymentType" value="contado" checked>
            <span>
              <strong>Pago de contado</strong>
              <small>Selecciona uno de los medios de pago disponibles.</small>
            </span>
          </label>

          <label class="checkout-option">
            <input type="radio" name="checkoutPaymentType" value="credito">
            <span>
              <strong>Comprar a crédito</strong>
              <small>Disponible para clientes con crédito aprobado y activo.</small>
            </span>
          </label>
        </div>

        <div id="checkoutMethodArea"></div>

        <div class="checkout-summary">
          <span>Resumen de tu compra</span>
          <div id="checkoutSummaryItems"></div>
          <strong id="checkoutSummaryTotal">$0</strong>
        </div>

        <div class="checkout-actions">
          <button type="button" id="checkoutSubmitBtn">
            Confirmar pedido
          </button>

          <button type="button" id="checkoutBackBtn">
            Volver al carrito
          </button>
        </div>

        <p id="checkoutMessage" class="checkout-message"></p>
      </div>

      <p id="cartMessage"></p>
    </section>
  `;

  document.body.appendChild(modal);

  fab.addEventListener('click', abrirCarrito);

  document.getElementById('closeCustomerCart')
    ?.addEventListener('click', cerrarCarrito);

  modal.addEventListener('click', event => {
    if (event.target === modal) cerrarCarrito();
  });

  document.getElementById('cartItems')
    ?.addEventListener('click', event => {
      const button = event.target.closest('button[data-action]');
      if (!button) return;

      const action = button.dataset.action;
      const productId = button.dataset.id;

      if (action === 'increase') cambiarCantidad(productId, 1);
      if (action === 'decrease') cambiarCantidad(productId, -1);
      if (action === 'remove') quitarDelCarrito(productId);
    });

  document.getElementById('confirmOrderBtn')
    ?.addEventListener('click', abrirCheckout);

  document.getElementById('checkoutBackBtn')
    ?.addEventListener('click', volverAlCarrito);

  document.getElementById('checkoutSubmitBtn')
    ?.addEventListener('click', confirmarPedido);

  document.querySelectorAll(
    'input[name="checkoutPaymentType"]'
  ).forEach(input => {
    input.addEventListener('change', async () => {
      tipoPagoSeleccionado = input.value;
      await actualizarOpcionesCheckout();
    });
  });

  document.addEventListener('keydown', manejarEscapeCarrito);
}

// ==================================================
// ABRIR Y CERRAR CARRITO
// ==================================================

function abrirCarrito() {
  const modal = document.getElementById('customerCartModal');
  if (!modal) return;

  modal.hidden = false;
  renderizarCarrito();
}

function cerrarCarrito() {
  const modal = document.getElementById('customerCartModal');
  if (modal) modal.hidden = true;
}

function manejarEscapeCarrito(event) {
  if (event.key === 'Escape') cerrarCarrito();
}

// ==================================================
// AGREGAR PRODUCTOS AL CARRITO
// ==================================================

function agregarAlCarrito(product) {
  const existente = carrito.get(product.id);

  if (existente) {
    existente.quantity += 1;
  } else {
    carrito.set(product.id, {
      product,
      quantity: 1
    });
  }

  checkoutAbierto = false;

  const checkoutArea = document.getElementById('checkoutArea');
  if (checkoutArea) checkoutArea.hidden = true;

  renderizarCarrito();
  notify('Producto agregado al carrito');
}

function cambiarCantidad(productId, cambio) {
  const item = carrito.get(productId);
  if (!item) return;

  item.quantity += cambio;

  if (item.quantity <= 0) {
    carrito.delete(productId);
  }

  renderizarCarrito();
}

function quitarDelCarrito(productId) {
  carrito.delete(productId);
  renderizarCarrito();
  notify('Producto eliminado del carrito');
}

// ==================================================
// MOSTRAR CARRITO
// ==================================================

function calcularTotalCarrito() {
  return Array.from(carrito.values()).reduce(
    (sum, item) =>
      sum + Number(item.product.sale_price) * item.quantity,
    0
  );
}

function renderizarCarrito() {
  const cartItems = document.getElementById('cartItems');
  const cartTotal = document.getElementById('cartTotal');
  const confirmButton = document.getElementById('confirmOrderBtn');
  const floatingCount = document.getElementById('cartFloatingCount');

  let cantidadTotal = 0;

  carrito.forEach(item => {
    cantidadTotal += item.quantity;
  });

  if (floatingCount) {
    floatingCount.textContent = cantidadTotal;
  }

  if (!cartItems || !cartTotal || !confirmButton) return;

  cartItems.replaceChildren();

  if (carrito.size === 0) {
    const empty = document.createElement('p');
    empty.className = 'cart-empty';
    empty.textContent = 'Todavía no has agregado productos.';

    cartItems.appendChild(empty);
  }

  carrito.forEach((item, productId) => {
    const product = item.product;
    const quantity = item.quantity;
    const subtotal = Number(product.sale_price) * quantity;

    const row = document.createElement('div');
    row.className = 'cart-item';

    if (product.image_url) {
      const image = document.createElement('img');
      image.src = product.image_url;
      image.alt = product.name;
      image.onerror = () => {
        image.hidden = true;
      };

      row.appendChild(image);
    }

    const info = document.createElement('div');
    info.className = 'cart-item-info';

    const name = document.createElement('strong');
    name.textContent = product.name;

    const price = document.createElement('small');
    price.textContent =
      `${money(product.sale_price)} c/u · Subtotal: ${money(subtotal)}`;

    const controls = document.createElement('div');
    controls.className = 'cart-controls';

    const decrease = document.createElement('button');
    decrease.type = 'button';
    decrease.textContent = '−';
    decrease.dataset.action = 'decrease';
    decrease.dataset.id = productId;

    const quantityText = document.createElement('span');
    quantityText.textContent = quantity;

    const increase = document.createElement('button');
    increase.type = 'button';
    increase.textContent = '+';
    increase.dataset.action = 'increase';
    increase.dataset.id = productId;

    controls.append(decrease, quantityText, increase);
    info.append(name, price, controls);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'cart-remove';
    remove.textContent = 'Quitar';
    remove.dataset.action = 'remove';
    remove.dataset.id = productId;

    row.append(info, remove);
    cartItems.appendChild(row);
  });

  cartTotal.textContent = money(calcularTotalCarrito());

  confirmButton.disabled =
    carrito.size === 0 || enviandoPedido;

  if (checkoutAbierto) actualizarResumenCheckout();
}

// ==================================================
// ABRIR CHECKOUT
// ==================================================

async function abrirCheckout() {
  if (carrito.size === 0 || enviandoPedido) return;
  checkoutAbierto = true;

  tipoPagoSeleccionado = 'contado';
  medioPagoSeleccionado = '';
  modalidadContadoSeleccionada = '';
  comprobanteCompraSeleccionado = null;
  frecuenciaSeleccionada = 'weekly';

  document.querySelectorAll(
    'input[name="checkoutPaymentType"]'
  ).forEach(input => {
    input.checked = input.value === 'contado';
  });

  const cartItemsEl = document.getElementById('cartItems');
  const cartTotalEl = document.querySelector('.cart-total');
  const confirmOrderBtnEl = document.getElementById('confirmOrderBtn');
  const checkoutAreaEl = document.getElementById('checkoutArea');
  const cartMessageEl = document.getElementById('cartMessage');

  if (cartItemsEl) cartItemsEl.hidden = true;
  if (cartTotalEl) cartTotalEl.hidden = true;
  if (confirmOrderBtnEl) confirmOrderBtnEl.hidden = true;
  if (checkoutAreaEl) checkoutAreaEl.hidden = false;
  if (cartMessageEl) cartMessageEl.textContent = '';

  actualizarResumenCheckout();

  await actualizarOpcionesCheckout();
}

// ==================================================
// VOLVER AL CARRITO
// ==================================================

function volverAlCarrito() {
  checkoutAbierto = false;

  const cartItemsEl = document.getElementById('cartItems');
  const cartTotalEl = document.querySelector('.cart-total');
  const confirmOrderBtnEl = document.getElementById('confirmOrderBtn');
  const checkoutAreaEl = document.getElementById('checkoutArea');
  const checkoutMessageEl = document.getElementById('checkoutMessage');

  if (cartItemsEl) cartItemsEl.hidden = false;
  if (cartTotalEl) cartTotalEl.hidden = false;
  if (confirmOrderBtnEl) confirmOrderBtnEl.hidden = false;
  if (checkoutAreaEl) checkoutAreaEl.hidden = true;
  if (checkoutMessageEl) checkoutMessageEl.textContent = '';
}

// ==================================================
// RESUMEN DEL CHECKOUT
// ==================================================

function actualizarResumenCheckout() {
  const container = document.getElementById('checkoutSummaryItems');
  const totalElement = document.getElementById('checkoutSummaryTotal');

  if (!container || !totalElement) return;

  container.replaceChildren();

  carrito.forEach(item => {
    const line = document.createElement('p');

    line.textContent =
      `${item.quantity} × ${item.product.name}: ` +
      money(Number(item.product.sale_price) * item.quantity);

    container.appendChild(line);
  });

  totalElement.textContent = money(calcularTotalCarrito());
}

// ==================================================
// CARGAR MEDIOS DE PAGO DESDE SUPABASE
// ==================================================

async function cargarMediosPagoClientes() {
  const { data, error } = await supabaseClient.rpc(
    'cliente_medios_pago_disponibles'
  );

  if (error) {
    console.error('Error cargando medios de pago:', error);
    throw new Error(
      'No fue posible consultar los medios de pago. Intenta nuevamente.'
    );
  }

  mediosPagoDisponibles = data || [];

  return mediosPagoDisponibles;
}

// ==================================================
// MOSTRAR DETALLE DEL MEDIO DE PAGO
// ==================================================

function mostrarDetalleMedioPago(metodo) {
  const detail = document.getElementById('checkoutPaymentDetail');
  if (!detail || !metodo) return;

  detail.replaceChildren();

  const fields = [
    ['Entidad', metodo.entity],
    ['Tipo de cuenta', metodo.account_type],
    ['Número de cuenta', metodo.account_number],
    ['Titular', metodo.account_holder],
    ['Documento del titular', metodo.holder_document],
    ['Instrucciones', metodo.instructions]
  ];

  fields.forEach(([label, value]) => {
    if (!value) return;

    const row = document.createElement('p');
    const strong = document.createElement('strong');

    strong.textContent = label + ': ';

    row.append(strong, document.createTextNode(value));
    detail.appendChild(row);
  });
}

// ==================================================
// ACTUALIZAR OPCIONES DE CHECKOUT
// ==================================================

async function actualizarOpcionesCheckout() {
  const area = document.getElementById('checkoutMethodArea');
  const message = document.getElementById('checkoutMessage');

  if (!area) return;

  area.replaceChildren();
  if (message) message.textContent = '';

  if (tipoPagoSeleccionado === 'contado') {
    const title = document.createElement('p');
    title.textContent = '¿Cómo deseas pagar?';
    area.appendChild(title);

    const transferencia = document.createElement('label');
    transferencia.className = 'checkout-option';
    transferencia.innerHTML = `
      <input type="radio" name="checkoutCashMode" value="transferencia">
      <span>
        <strong>Transferencia o consignación</strong>
        <small>Realiza el pago y adjunta el comprobante.</small>
      </span>
    `;

    const contraEntrega = document.createElement('label');
    contraEntrega.className = 'checkout-option';
    contraEntrega.innerHTML = `
      <input type="radio" name="checkoutCashMode" value="contra_entrega">
      <span>
        <strong>Pago contra entrega</strong>
        <small>Paga cuando recibas tu pedido.</small>
      </span>
    `;

    area.append(transferencia, contraEntrega);

    area.querySelectorAll('input[name="checkoutCashMode"]')
      .forEach(input => {
        input.checked = input.value === modalidadContadoSeleccionada;

        input.addEventListener('change', async () => {
          modalidadContadoSeleccionada = input.value;
          medioPagoSeleccionado = '';
          comprobanteCompraSeleccionado = null;
          await actualizarOpcionesCheckout();
        });
      });

    if (!modalidadContadoSeleccionada) {
      medioPagoSeleccionado = '';
      comprobanteCompraSeleccionado = null;
      return;
    }

    if (modalidadContadoSeleccionada === 'contra_entrega') {
      medioPagoSeleccionado = '';
      comprobanteCompraSeleccionado = null;

      const note = document.createElement('p');
      note.textContent =
        'Tu pedido será enviado para aprobación. Pagarás al recibirlo.';
      area.appendChild(note);
      return;
    }

    const loading = document.createElement('p');
    loading.textContent = 'Consultando medios de pago disponibles...';
    area.appendChild(loading);

    try {
      await cargarMediosPagoClientes();
      area.querySelectorAll('p').forEach(p => {
        if (p === loading) p.remove();
      });

      if (!mediosPagoDisponibles.length) {
        const empty = document.createElement('p');
        empty.textContent =
          'No hay medios de pago activos. Contacta al administrador.';
        area.appendChild(empty);
        medioPagoSeleccionado = '';
        return;
      }

      const field = document.createElement('div');
      field.className = 'checkout-field';

      const label = document.createElement('label');
      label.textContent = 'Selecciona tu medio de pago';

      const select = document.createElement('select');
      select.id = 'checkoutPaymentMethod';

      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Elige un medio de pago';
      select.appendChild(placeholder);

      mediosPagoDisponibles.forEach(method => {
        const option = document.createElement('option');
        option.value = method.id;
        option.textContent = method.name +
          (method.entity ? ' · ' + method.entity : '');
        select.appendChild(option);
      });

      select.addEventListener('change', () => {
        medioPagoSeleccionado = select.value;

        const method = mediosPagoDisponibles.find(
          item => item.id === medioPagoSeleccionado
        );

        mostrarDetalleMedioPago(method);
      });

      field.append(label, select);

      const detail = document.createElement('div');
      detail.id = 'checkoutPaymentDetail';
      detail.className = 'checkout-payment-detail';

      const fileField = document.createElement('div');
      fileField.className = 'checkout-field';

      const fileLabel = document.createElement('label');
      fileLabel.textContent = 'Adjunta el comprobante de pago';

      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.id = 'checkoutPurchaseProof';
      fileInput.accept = 'image/jpeg,image/png,image/webp';

      fileInput.addEventListener('change', () => {
        comprobanteCompraSeleccionado =
          fileInput.files && fileInput.files[0]
            ? fileInput.files[0]
            : null;
      });

      const fileNote = document.createElement('small');
      fileNote.textContent =
        'Formatos JPG, PNG o WEBP. Tamaño máximo: 5 MB.';

      fileField.append(fileLabel, fileInput, fileNote);
      area.append(field, detail, fileField);

      medioPagoSeleccionado = '';

    } catch (error) {
      area.replaceChildren();

      const errorElement = document.createElement('p');
      errorElement.textContent = error.message;
      area.appendChild(errorElement);
    }

  } else {
    medioPagoSeleccionado = '';
    modalidadContadoSeleccionada = '';
    comprobanteCompraSeleccionado = null;

    const field = document.createElement('div');
    field.className = 'checkout-field';

    const label = document.createElement('label');
    label.textContent = 'Selecciona la frecuencia de pago';

    const weekly = document.createElement('label');
    weekly.className = 'checkout-option';
    weekly.innerHTML = `
      <input type="radio" name="checkoutFrequency" value="weekly"
      ${frecuenciaSeleccionada === 'weekly' ? 'checked' : ''}>
      <span>
        <strong>Semanal</strong>
        <small>4 cuotas, con vencimientos cada 7 días.</small>
      </span>
    `;

    const biweekly = document.createElement('label');
    biweekly.className = 'checkout-option';
    biweekly.innerHTML = `
      <input type="radio" name="checkoutFrequency" value="biweekly"
      ${frecuenciaSeleccionada === 'biweekly' ? 'checked' : ''}>
      <span>
        <strong>Quincenal</strong>
        <small>2 cuotas, con vencimientos cada 15 días.</small>
      </span>
    `;

    weekly.querySelector('input').addEventListener('change', () => {
      frecuenciaSeleccionada = 'weekly';
    });

    biweekly.querySelector('input').addEventListener('change', () => {
      frecuenciaSeleccionada = 'biweekly';
    });

    field.append(label, weekly, biweekly);

    const note = document.createElement('p');
    note.textContent =
      'La compra a crédito requiere una cuenta aprobada y activa. ' +
      'El sistema verificará tu cupo al confirmar.';

    area.append(field, note);
  }
}

// ==================================================
// VALIDAR DATOS DEL CHECKOUT
// ==================================================

function validarCheckout() {
  if (carrito.size === 0) {
    throw new Error('Tu carrito está vacío.');
  }

  if (tipoPagoSeleccionado === 'contado') {
    if (!['transferencia', 'contra_entrega'].includes(
      modalidadContadoSeleccionada
    )) {
      throw new Error('Selecciona cómo deseas pagar.');
    }

    if (modalidadContadoSeleccionada === 'contra_entrega') {
      return;
    }

    if (!medioPagoSeleccionado) {
      throw new Error('Selecciona un medio de pago.');
    }

    const existe = mediosPagoDisponibles.some(
      method => method.id === medioPagoSeleccionado
    );

    if (!existe) {
      throw new Error(
        'El medio de pago seleccionado ya no está disponible. Vuelve a seleccionarlo.'
      );
    }

    if (!comprobanteCompraSeleccionado) {
      throw new Error('Adjunta el comprobante de tu transferencia.');
    }

    const tiposPermitidos = [
      'image/jpeg',
      'image/png',
      'image/webp'
    ];

    if (!tiposPermitidos.includes(comprobanteCompraSeleccionado.type)) {
      throw new Error('El comprobante debe ser JPG, PNG o WEBP.');
    }

    if (comprobanteCompraSeleccionado.size > 5 * 1024 * 1024) {
      throw new Error('El comprobante no puede superar los 5 MB.');
    }

    return;
  }

  if (tipoPagoSeleccionado === 'credito') {
    if (!['weekly', 'biweekly'].includes(frecuenciaSeleccionada)) {
      throw new Error('Selecciona una frecuencia de pago válida.');
    }

    return;
  }

  throw new Error('Selecciona una modalidad de pago válida.');
}

// ==================================================
// CONFIRMAR PEDIDO
// ==================================================

async function confirmarPedido() {
  if (enviandoPedido || carrito.size === 0) return;

  const confirmButton =
    document.getElementById('checkoutSubmitBtn');

  const message =
    document.getElementById('checkoutMessage');

  if (!confirmButton || !message) return;

  try {
    const { data: sessionData, error: sessionError } =
      await supabaseClient.auth.getSession();

    if (sessionError) throw sessionError;

    if (!sessionData.session) {
      throw new Error(
        'Tu sesión ha terminado. Inicia sesión nuevamente para confirmar el pedido.'
      );
    }

    validarCheckout();

    const productosParaEnviar = Array.from(
      carrito.entries()
    ).map(([productId, item]) => ({
      product_id: productId,
      quantity: item.quantity
    }));

    const productosValidos = productosParaEnviar.every(item => {
      const idValido =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
          .test(item.product_id);

      return idValido &&
        Number.isInteger(item.quantity) &&
        item.quantity > 0 &&
        item.quantity <= 10000;
    });

    if (!productosValidos || productosParaEnviar.length === 0) {
      throw new Error(
        'Hay productos o cantidades inválidas en el carrito.'
      );
    }

    const totalEstimado = calcularTotalCarrito();

    const metodoSeleccionado =
      tipoPagoSeleccionado === 'contado' &&
      modalidadContadoSeleccionada === 'transferencia'
        ? mediosPagoDisponibles.find(
            method => method.id === medioPagoSeleccionado
          )
        : null;

    let detallePago = '';

    if (tipoPagoSeleccionado === 'contado') {
      if (modalidadContadoSeleccionada === 'transferencia') {
        detallePago =
          'Pago anticipado por transferencia: ' +
          (metodoSeleccionado?.name || 'Medio seleccionado') +
          ' · Comprobante adjunto';
      } else {
        detallePago = 'Pago contra entrega';
      }
    } else {
      detallePago =
        'Compra a crédito · Frecuencia: ' +
        (frecuenciaSeleccionada === 'weekly'
          ? 'Semanal'
          : 'Quincenal');
    }

    const mensajeConfirmacion =
      `¿Deseas confirmar tu pedido?\n\n` +
      `Productos diferentes: ${productosParaEnviar.length}\n` +
      `Total estimado: ${money(totalEstimado)}\n\n` +
      `${detallePago}\n\n` +
      `El pedido será enviado al administrador para su gestión.`;

    if (!confirm(mensajeConfirmacion)) return;

    enviandoPedido = true;
    confirmButton.disabled = true;
    confirmButton.textContent = 'Enviando pedido...';

    message.textContent =
      'Verificando disponibilidad, pago y registrando tu pedido...';

    let proofPath = null;

    if (
      tipoPagoSeleccionado === 'contado' &&
      modalidadContadoSeleccionada === 'transferencia'
    ) {
      const archivo = comprobanteCompraSeleccionado;

      const extensiones = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp'
      };

      const extension = extensiones[archivo.type];

      if (!extension) {
        throw new Error('Formato de comprobante no permitido.');
      }

      proofPath =
        `${sessionData.session.user.id}/` +
        `${crypto.randomUUID()}.${extension}`;

      message.textContent = 'Subiendo comprobante de pago...';

      const { error: uploadError } = await supabaseClient
        .storage
        .from('comprobantes_compras')
        .upload(proofPath, archivo, {
          cacheControl: '3600',
          upsert: false,
          contentType: archivo.type
        });

      if (uploadError) {
        throw new Error(
          'No se pudo subir el comprobante. Intenta nuevamente: ' +
          uploadError.message
        );
      }
    }

    message.textContent = 'Registrando tu pedido...';

    const { data, error } = await supabaseClient.rpc(
      'confirmar_pedido_cliente_v3',
      {
        p_productos: productosParaEnviar,
        p_payment_type: tipoPagoSeleccionado,
        p_payment_method_id:
          tipoPagoSeleccionado === 'contado' &&
          modalidadContadoSeleccionada === 'transferencia'
            ? medioPagoSeleccionado
            : null,
        p_repayment_frequency:
          tipoPagoSeleccionado === 'credito'
            ? frecuenciaSeleccionada
            : null,
        p_payment_mode:
          tipoPagoSeleccionado === 'contado'
            ? modalidadContadoSeleccionada
            : null,
        p_proof_path: proofPath
      }
    );

    if (error) throw error;

    if (!data) {
      throw new Error(
        'No recibimos la confirmación del pedido. Verifica el estado antes de volver a intentarlo.'
      );
    }

    carrito.clear();

    checkoutAbierto = false;
    medioPagoSeleccionado = '';
    modalidadContadoSeleccionada = '';
    comprobanteCompraSeleccionado = null;
    frecuenciaSeleccionada = 'weekly';
    tipoPagoSeleccionado = 'contado';

    renderizarCarrito();

    const checkoutAreaEl = document.getElementById('checkoutArea');
    const cartItemsEl = document.getElementById('cartItems');
    const cartTotalEl = document.querySelector('.cart-total');
    const confirmOrderBtnEl = document.getElementById('confirmOrderBtn');
    const cartMessageEl = document.getElementById('cartMessage');

    if (checkoutAreaEl) checkoutAreaEl.hidden = true;
    if (cartItemsEl) cartItemsEl.hidden = false;
    if (cartTotalEl) cartTotalEl.hidden = false;
    if (confirmOrderBtnEl) confirmOrderBtnEl.hidden = false;

    if (cartMessageEl) {
      cartMessageEl.textContent = '¡Tu pedido fue registrado correctamente!';
    }

    message.textContent = '';

    notify('¡Pedido registrado correctamente!');

    await cargarCatalogoClientes();
    await cargarPedidosCliente();

    message.textContent =
      '¡Tu pedido fue registrado correctamente! Ya puedes consultar su estado en Mis pedidos.';

  } catch (error) {
    console.error('Error confirmando pedido:', error);

    let mensajeError =
      error.message || 'No se pudo confirmar el pedido.';

    const errorLower = mensajeError.toLowerCase();

    if (
      errorLower.includes('existencias insuficientes') ||
      errorLower.includes('stock insuficiente')
    ) {
      mensajeError =
        'No hay suficientes existencias de uno de los productos. Actualiza el catálogo.';

    } else if (
      errorLower.includes('ya no está disponible') ||
      errorLower.includes('no está activo')
    ) {
      mensajeError =
        'Uno de los productos ya no está disponible. Actualiza el catálogo.';

    } else if (
      errorLower.includes('cupo insuficiente')
    ) {
      mensajeError =
        'No tienes suficiente cupo disponible para esta compra.';

    } else if (
      errorLower.includes('crédito aprobado') ||
      errorLower.includes('cuenta de crédito')
    ) {
      mensajeError =
        'No tienes un crédito aprobado y activo. Puedes solicitar tu cupo desde la sección de crédito.';

    } else if (
      errorLower.includes('medio de pago')
    ) {
      mensajeError =
        'El medio de pago no está disponible. Vuelve a seleccionarlo.';

    } else if (
      errorLower.includes('frecuencia')
    ) {
      mensajeError =
        'Debes seleccionar una frecuencia semanal o quincenal.';

    } else if (
      errorLower.includes('autenticado') ||
      errorLower.includes('sesión')
    ) {
      mensajeError =
        'Tu sesión no está activa. Inicia sesión nuevamente.';
    }

    message.textContent = 'Error: ' + mensajeError;

    notify('No se pudo confirmar el pedido');

  } finally {
    enviandoPedido = false;

    if (confirmButton) {
      confirmButton.disabled = false;
      confirmButton.textContent = 'Confirmar pedido';
    }

    renderizarCarrito();
  }
}

// ==================================================
// CATÁLOGO DE CLIENTES
// ==================================================

async function cargarCatalogoClientes() {
  if (!customerCatalog) return;

  if (customerMessage) customerMessage.textContent = 'Cargando catálogo...';
  customerCatalog.replaceChildren();

  const { data, error } = await supabaseClient
    .from('catalogo_clientes')
    .select('id, name, description, category, sale_price, image_url')
    .order('name', { ascending: true });

  if (error) {
    console.error('Error cargando catálogo:', error);

    if (customerMessage) {
      customerMessage.textContent =
        'No se pudo cargar el catálogo. Intenta nuevamente.';
    }

    customerCatalog.textContent =
      'No fue posible consultar los productos.';

    return;
  }

  customerProducts = data || [];

  const disponibles = new Set(
    customerProducts.map(product => product.id)
  );

  for (const productId of carrito.keys()) {
    if (!disponibles.has(productId)) {
      carrito.delete(productId);
    }
  }

  cargarCategoriasClientes();
  mostrarProductosClientes();
  renderizarCarrito();

  if (customerMessage) {
    customerMessage.textContent =
      `${customerProducts.length} producto(s) en nuestro catálogo.`;
  }
}

// ==================================================
// CATEGORÍAS DEL CATÁLOGO DEL CLIENTE
// ==================================================

function cargarCategoriasClientes() {
  if (!customerCategory) return;

  const categoriaActual = customerCategory.value;

  customerCategory.replaceChildren();

  const todas = document.createElement('option');
  todas.value = '';
  todas.textContent = 'Todas las categorías';

  customerCategory.appendChild(todas);

  const categorias = [
    ...new Set(
      customerProducts
        .map(product => product.category)
        .filter(category => category && category.trim())
    )
  ].sort((a, b) => a.localeCompare(b, 'es'));

  categorias.forEach(category => {
    const option = document.createElement('option');
    option.value = category;
    option.textContent = category;

    customerCategory.appendChild(option);
  });

  if (categorias.includes(categoriaActual)) {
    customerCategory.value = categoriaActual;
  }
}

// ==================================================
// TARJETA DE PRODUCTO PARA CLIENTES
// ==================================================

function crearTarjetaCliente(product) {
  const card = document.createElement('article');
  card.className = 'customer-product';

  if (product.image_url) {
    const image = document.createElement('img');

    image.src = product.image_url;
    image.alt = product.name || 'Producto AP ACCESORIOS';
    image.loading = 'lazy';
    image.decoding = 'async';

    image.onerror = () => {
      image.hidden = true;
    };

    card.appendChild(image);
  }

  const info = document.createElement('div');
  info.className = 'customer-product-info';

  const name = document.createElement('h3');
  name.textContent = product.name || 'Producto';

  const category = document.createElement('p');
  category.className = 'customer-product-category';
  category.textContent = product.category || 'Accesorios';

  const description = document.createElement('p');
  description.className = 'customer-product-description';

  description.textContent =
    product.description ||
    'Consulta más información sobre este producto.';

  const price = document.createElement('p');
  price.className = 'customer-product-price';
  price.textContent = money(product.sale_price);

  const addButton = document.createElement('button');
  addButton.type = 'button';
  addButton.className = 'add-cart-btn';
  addButton.textContent = 'Agregar al carrito';

  addButton.addEventListener('click', () => {
    agregarAlCarrito(product);
  });

  info.append(name, category, description, price);
  card.append(info, addButton);

  return card;
}

// ==================================================
// MOSTRAR PRODUCTOS DEL CLIENTE
// ==================================================

function mostrarProductosClientes() {
  if (!customerCatalog) return;

  const search = (customerSearch?.value || '').trim().toLowerCase();
  const category = customerCategory?.value || '';

  const filtrados = customerProducts.filter(product => {
    const name = (product.name || '').toLowerCase();
    const description =
      (product.description || '').toLowerCase();

    const productCategory = product.category || '';

    const coincideTexto =
      name.includes(search) ||
      description.includes(search);

    const coincideCategoria =
      !category || productCategory === category;

    return coincideTexto && coincideCategoria;
  });

  customerCatalog.replaceChildren();

  if (!filtrados.length) {
    const empty = document.createElement('p');
    empty.className = 'customer-empty';

    empty.textContent =
      'No encontramos productos con esa búsqueda.';

    customerCatalog.appendChild(empty);
    return;
  }

  filtrados.forEach(product => {
    customerCatalog.appendChild(
      crearTarjetaCliente(product)
    );
  });
}

customerSearch?.addEventListener(
  'input',
  mostrarProductosClientes
);

customerCategory?.addEventListener(
  'change',
  mostrarProductosClientes
);

// ==================================================
// CAMBIAR TEMA
// ==================================================

document.getElementById('themeBtn')
  ?.addEventListener('click', () => {
    document.body.classList.toggle('light');
  });

// ==================================================
// DETECTAR RECUPERACIÓN DE CONTRASEÑA
// ==================================================

supabaseClient.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') {
    showResetPassword();
  }
});

// ==================================================
// COMPROBAR SESIÓN EXISTENTE
// ==================================================

async function iniciarAplicacion() {
  const { data, error } =
    await supabaseClient.auth.getSession();

  if (error || !data.session) {
    showLogin();
    return;
  }

  const hash = window.location.hash;
  const params = new URLSearchParams(hash.replace(/^#/, ''));

  if (params.get('type') === 'recovery') {
    showResetPassword();
    return;
  }

  await dirigirSegunRol(data.session.user);
}


// ==================================================
// APEOPLE - NAVEGACIÓN INTERNA
// ==================================================

let apeopleVistaActual = 'community';
let apeoplePublicaciones = [];
let apeopleExperiencias = [];
let apeopleMisPublicaciones = [];
let apeopleFiltroEstado = '';
let apeopleProductoFiltro = null;
let apeopleOffset = 0;
let apeopleCargando = false;

function mostrarVistaAPeople(nombre) {
  const vistas = {
    community: document.getElementById('apeopleCommunityView'),
    experiences: document.getElementById('apeopleExperiencesView'),
    publications: document.getElementById('apeoplePublicationsView')
  };

  if (!vistas[nombre]) return;


  apeopleVistaActual = nombre;

  if (nombre === 'community') {
    cargarComunidadAPeople(true);
  }

  if (nombre === 'experiences') {
    cargarExperienciasAPeople();
  }


  Object.entries(vistas).forEach(([key, section]) => {
    if (section) {
      section.hidden = key !== nombre;
    }
  });

  document.querySelectorAll('[data-apeople-view]')
    .forEach(button => {
      const activa = button.dataset.apeopleView === nombre;

      button.classList.toggle('active', activa);
      button.setAttribute('aria-pressed', String(activa));
    });
}

document.querySelectorAll('[data-apeople-view]')
  .forEach(button => {
    button.addEventListener('click', () => {
      mostrarVistaAPeople(button.dataset.apeopleView);
    });
  });

// ==================================================
// APEOPLE - NAVEGACIÓN INTERNA DEL ADMINISTRADOR
// ==================================================

function mostrarVistaAPeopleAdmin(nombre) {
  const vistas = {
    reviews: document.getElementById('adminAPeopleReviewsView'),
    comments: document.getElementById('adminAPeopleCommentsView')
  };

  if (!vistas[nombre]) return;

  Object.entries(vistas).forEach(([key, section]) => {
    if (section) {
      section.hidden = key !== nombre;
    }
  });

  document.querySelectorAll('[data-admin-apeople-view]')
    .forEach(button => {
      const activa = button.dataset.adminApeopleView === nombre;

      button.classList.toggle('active', activa);
      button.setAttribute('aria-pressed', String(activa));
    });
}

document.querySelectorAll('[data-admin-apeople-view]')
  .forEach(button => {
    button.addEventListener('click', () => {
      mostrarVistaAPeopleAdmin(button.dataset.adminApeopleView);
    });
  });


// ==================================================
// APEOPLE - CARGAR PUBLICACIONES DE LA COMUNIDAD
// ==================================================

async function cargarComunidadAPeople(reiniciar = true) {
  const mensaje = document.getElementById('apeopleCommunityMessage');
  const feed = document.getElementById('apeopleFeed');
  const botonMas = document.getElementById('apeopleLoadMoreBtn');

  if (!mensaje || !feed || apeopleCargando) return;

  apeopleCargando = true;

  if (reiniciar) {
    apeopleOffset = 0;
    apeoplePublicaciones = [];
    feed.replaceChildren();
  }

  mensaje.textContent = 'Consultando publicaciones...';

  if (botonMas) botonMas.hidden = true;

  try {
    const { data, error } = await supabaseClient.rpc(
      'apeople_obtener_publicaciones',
      {
        p_product_id: apeopleProductoFiltro,
        p_limit: 20,
        p_offset: apeopleOffset
      }
    );

    if (error) throw error;

    const publicaciones = data || [];

    apeoplePublicaciones.push(...publicaciones);
    apeopleOffset += publicaciones.length;

    renderizarComunidadAPeople();

    mensaje.textContent = apeoplePublicaciones.length
      ? ''
      : 'Todavía no hay publicaciones. ¡Comparte tu experiencia!';

    if (botonMas) {
      botonMas.hidden = publicaciones.length < 20;
    }

  } catch (error) {
    console.error('Error cargando APeople:', error);

    mensaje.textContent =
      'No se pudieron cargar las publicaciones. Intenta nuevamente.';

  } finally {
    apeopleCargando = false;
  }
}

// ==================================================
// APEOPLE - MOSTRAR PUBLICACIONES
// ==================================================

function renderizarComunidadAPeople() {
  const feed = document.getElementById('apeopleFeed');

  if (!feed) return;

  feed.replaceChildren();

  apeoplePublicaciones.forEach(publicacion => {
    feed.appendChild(crearTarjetaAPeople(publicacion));
  });
}

function crearTarjetaAPeople(publicacion) {
  const tarjeta = document.createElement('article');
  tarjeta.className = 'apeople-post';
  tarjeta.dataset.reviewId = publicacion.id;

  const estrellas = Math.max(
    0,
    Math.min(5, Math.trunc(Number(publicacion.rating) || 0))
  );

  tarjeta.innerHTML = `
    <div class="apeople-post-header">

      <div class="apeople-avatar">
        ${escapeHTML(
          (publicacion.nombre_publico || 'C')
            .charAt(0)
            .toUpperCase()
        )}
      </div>

      <div class="apeople-author">
        <strong>
          ${escapeHTML(
            publicacion.nombre_publico || 'Comprador verificado'
          )}
        </strong>

        <small class="apeople-verified">
          ✓ Compra verificada
        </small>

        <small class="muted">
          ${escapeHTML(formatoFecha(publicacion.published_at))}
        </small>
      </div>

    </div>

    <div class="apeople-product-name">
      ${escapeHTML(publicacion.product_name || 'Producto')}
    </div>

    <div class="apeople-stars"
         aria-label="${estrellas} de 5 estrellas">
      ${'★'.repeat(estrellas)}${'☆'.repeat(5 - estrellas)}
    </div>

    <div class="apeople-review-text">
      ${escapeHTML(publicacion.review_text || '')}
    </div>

    <div class="apeople-experience-details">

      <p>
        Entrega:
        <strong>
          ${escapeHTML(publicacion.delivery_speed || '')}
        </strong>
      </p>

      <p>
        Estado del producto:
        <strong>
          ${escapeHTML(publicacion.product_condition || '')}
        </strong>
      </p>

      <p>
        Cumplió las expectativas:
        <strong>
          ${publicacion.met_expectations ? 'Sí' : 'No'}
        </strong>
      </p>

    </div>

    <div class="apeople-post-photos"></div>

    <div class="apeople-post-actions">

      <button
        type="button"
        
class="apeople-like-btn"
aria-label="Me gusta"
aria-pressed="${Boolean(publicacion.liked_by_me)}"

      >
        ${publicacion.liked_by_me ? '♥' : '♡'}
        ${Number(publicacion.total_likes) || 0}
      </button>

      <button
        type="button"
        class="apeople-comment-btn"
aria-expanded="false"
      >
        Comentarios
        ${Number(publicacion.total_comments) || 0}
      </button>

    </div>
  `;

  
  
  const botonLike = tarjeta.querySelector('.apeople-like-btn');

  botonLike?.addEventListener('click', () => {
    cambiarMeGustaAPeople(publicacion, botonLike);
  });

  const botonComentarios = tarjeta.querySelector(
    '.apeople-comment-btn'
  );

  botonComentarios?.addEventListener('click', () => {
    abrirComentariosAPeople(
      publicacion,
      tarjeta,
      botonComentarios
    );
  });

  return tarjeta;
}



// ==================================================
// APEOPLE - ACTUALIZAR Y CARGAR MÁS PUBLICACIONES
// ==================================================

document.getElementById('apeopleRefreshBtn')
  ?.addEventListener('click', () => {
    cargarComunidadAPeople(true);
  });

document.getElementById('apeopleLoadMoreBtn')
  ?.addEventListener('click', () => {
    cargarComunidadAPeople(false);
  });


// ==================================================
// APEOPLE - ME GUSTA
// ==================================================

async function cambiarMeGustaAPeople(publicacion, boton) {
  if (!boton || boton.disabled) return;

  const estadoAnterior = Boolean(publicacion.liked_by_me);
  const nuevoEstado = !estadoAnterior;

  boton.disabled = true;

  try {
    const { data, error } = await supabaseClient.rpc(
      'apeople_me_gusta',
      {
        p_review_id: publicacion.id,
        p_liked: nuevoEstado
      }
    );

    if (error) throw error;

    if (data !== nuevoEstado) {
      throw new Error('No se pudo confirmar la reacción.');
    }

    publicacion.liked_by_me = nuevoEstado;

    publicacion.total_likes = Math.max(
      0,
      (Number(publicacion.total_likes) || 0) +
      (nuevoEstado ? 1 : -1)
    );

    boton.textContent =
      `${nuevoEstado ? '♥' : '♡'} ${publicacion.total_likes}`;

    boton.classList.toggle('liked', nuevoEstado);

    boton.setAttribute(
      'aria-pressed',
      String(nuevoEstado)
    );

  } catch (error) {
    console.error('Error registrando Me gusta:', error);

    notify('No se pudo registrar tu reacción. Intenta nuevamente.');

  } finally {
    boton.disabled = false;
  }
}


// ==================================================
// APEOPLE - COMENTARIOS DE PUBLICACIONES
// ==================================================

function abrirComentariosAPeople(publicacion, tarjeta, boton) {
  let panel = tarjeta.querySelector('.apeople-comments-panel');

  if (panel) {
    panel.hidden = !panel.hidden;

    boton.setAttribute(
      'aria-expanded',
      String(!panel.hidden)
    );

    if (!panel.hidden) {
      cargarComentariosAPeople(publicacion.id, panel);
    }

    return;
  }

  panel = document.createElement('section');
  panel.className = 'apeople-comments-panel';

  panel.innerHTML = `
    <div class="apeople-comments-heading">
      <strong>Comentarios</strong>
    </div>

    <p class="apeople-comments-message muted"
       aria-live="polite"></p>

    <div class="apeople-comments-list"></div>

    <form class="apeople-comment-form">

      <textarea
        class="apeople-comment-input"
        placeholder="Comparte tu opinión..."
        aria-label="Escribe tu comentario"
        maxlength="1000"
        rows="3"
        required
      ></textarea>

      <button
        type="submit"
        class="primary-btn"
      >
        Publicar comentario
      </button>

    </form>
  `;

  tarjeta.appendChild(panel);

  boton.setAttribute('aria-expanded', 'true');

  const formulario = panel.querySelector(
    '.apeople-comment-form'
  );

  formulario.addEventListener('submit', event => {
    event.preventDefault();

    enviarComentarioAPeople(
      publicacion,
      panel,
      boton
    );
  });

  cargarComentariosAPeople(publicacion.id, panel);
}

// ==================================================
// APEOPLE - CONSULTAR COMENTARIOS
// ==================================================

async function cargarComentariosAPeople(reviewId, panel) {
  const lista = panel.querySelector('.apeople-comments-list');

  const mensaje = panel.querySelector(
    '.apeople-comments-message'
  );

  mensaje.textContent = 'Consultando comentarios...';

  try {
    const { data, error } = await supabaseClient
      .from('comunidad_comentarios')
      .select('id, nombre_publico, comment_text, created_at')
      .eq('review_id', reviewId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw error;

    lista.replaceChildren();

    const comentarios = data || [];

    comentarios.forEach(comentario => {
      const elemento = document.createElement('article');

      elemento.className = 'apeople-comment';

      elemento.innerHTML = `
        <div class="apeople-comment-header">

          <strong>
            ${escapeHTML(
              comentario.nombre_publico ||
              'Comprador verificado'
            )}
          </strong>

          <small class="muted">
            ${escapeHTML(
              formatoFecha(comentario.created_at)
            )}
          </small>

        </div>

        <p>
          ${escapeHTML(comentario.comment_text || '')}
        </p>
      `;

      lista.appendChild(elemento);
    });

    mensaje.textContent = comentarios.length
      ? ''
      : 'Sé el primero en comentar.';

  } catch (error) {
    console.error('Error cargando comentarios:', error);

    mensaje.textContent =
      'No se pudieron consultar los comentarios.';
  }
}

// ==================================================
// APEOPLE - PUBLICAR COMENTARIO
// ==================================================

async function enviarComentarioAPeople(
  publicacion,
  panel,
  botonComentarios
) {
  const campo = panel.querySelector('.apeople-comment-input');

  const botonEnviar = panel.querySelector(
    'button[type="submit"]'
  );

  if (botonEnviar.disabled) return;

  const comentario = campo.value.trim();

  if (!comentario || comentario.length > 1000) {
    notify('Escribe un comentario válido.');
    return;
  }

  botonEnviar.disabled = true;
  campo.disabled = true;
  botonEnviar.textContent = 'Publicando...';

  try {
    const { data, error } = await supabaseClient.rpc(
      'apeople_comentar',
      {
        p_review_id: publicacion.id,
        p_comment_text: comentario
      }
    );

    if (error) throw error;

    if (!data) {
      throw new Error('No se confirmó el comentario.');
    }

    campo.value = '';

    publicacion.total_comments =
      (Number(publicacion.total_comments) || 0) + 1;

    botonComentarios.textContent =
      `Comentarios ${publicacion.total_comments}`;

    notify('Comentario publicado correctamente.');

    await cargarComentariosAPeople(
      publicacion.id,
      panel
    );

  } catch (error) {
    console.error('Error publicando comentario:', error);

    notify('No se pudo publicar el comentario.');

  } finally {
    botonEnviar.disabled = false;
    campo.disabled = false;
    botonEnviar.textContent = 'Publicar comentario';
  }
}


// ==================================================
// APEOPLE - EXPERIENCIAS PENDIENTES
// ==================================================

async function cargarExperienciasAPeople() {
  const lista = document.getElementById(
    'apeopleExperiencesList'
  );

  const mensaje = document.getElementById(
    'apeopleExperiencesMessage'
  );

  const contador = document.getElementById(
    'apeoplePendingCount'
  );

  if (!lista || !mensaje) return;

  mensaje.textContent = 'Consultando tus experiencias...';

  lista.replaceChildren();

  try {
    const { data, error } = await supabaseClient.rpc(
      'cliente_productos_pendientes_resena'
    );

    if (error) throw error;

    apeopleExperiencias = data || [];

    if (contador) {
      contador.textContent = apeopleExperiencias.length;
      contador.hidden = apeopleExperiencias.length === 0;
    }

    if (!apeopleExperiencias.length) {
      mensaje.textContent =
        'No tienes experiencias pendientes por compartir.';

      return;
    }

    mensaje.textContent =
      'Califica los productos que has recibido.';

    apeopleExperiencias.forEach(experiencia => {
      lista.appendChild(
        crearTarjetaExperienciaAPeople(experiencia)
      );
    });

  } catch (error) {
    console.error('Error consultando experiencias:', error);

    apeopleExperiencias = [];

    if (contador) contador.hidden = true;

    mensaje.textContent =
      'No se pudieron consultar tus experiencias.';
  }
}

// ==================================================
// APEOPLE - TARJETA DE EXPERIENCIA
// ==================================================

function crearTarjetaExperienciaAPeople(experiencia) {
  const tarjeta = document.createElement('article');

  tarjeta.className = 'apeople-experience-card';

  const imagen = document.createElement('img');

  imagen.className = 'apeople-experience-image';
  imagen.alt = experiencia.product_name || 'Producto';
  imagen.loading = 'lazy';

  if (experiencia.image_url) {
    imagen.src = experiencia.image_url;
  } else {
    imagen.hidden = true;
  }

  imagen.addEventListener('error', () => {
    imagen.hidden = true;
  });

  const informacion = document.createElement('div');

  informacion.className = 'apeople-experience-info';

  const nombre = document.createElement('strong');

  nombre.textContent =
    experiencia.product_name || 'Producto';

  const fecha = document.createElement('small');

  fecha.className = 'muted';

  fecha.textContent =
    'Recibido: ' + formatoFecha(experiencia.delivered_at);

  const estado = document.createElement('span');

  estado.className = 'apeople-experience-status';

  estado.textContent =
    experiencia.review_status === 'draft'
      ? 'Encuesta guardada'
      : 'Pendiente de calificar';

  const boton = document.createElement('button');

  boton.type = 'button';
  boton.className = 'primary-btn apeople-rate-btn';

  boton.textContent =
    experiencia.review_status === 'draft'
      ? 'Continuar experiencia'
      : 'Calificar producto';

  
  boton.addEventListener('click', () => {
    abrirEncuestaAPeople(experiencia);
  });


  informacion.append(
    nombre,
    fecha,
    estado,
    boton
  );

  tarjeta.append(imagen, informacion);

  return tarjeta;
}


// ==================================================
// APEOPLE - ENCUESTA DE SATISFACCIÓN
// ==================================================

async function abrirEncuestaAPeople(experiencia) {
  document.getElementById('apeopleSurveyModal')?.remove();

  const modal = document.createElement('dialog');

  modal.id = 'apeopleSurveyModal';
  modal.className = 'apeople-survey-modal';

  modal.innerHTML = `
    <div class="apeople-survey-content">

      <div class="apeople-survey-header">
        <div>
          <p class="eyebrow">APEOPLE</p>
          <h2>Cuéntanos tu experiencia</h2>
        </div>

        <button
          type="button"
          class="secondary-btn"
          id="apeopleCloseSurvey"
          aria-label="Cerrar encuesta"
        >✕</button>
      </div>

      <p class="muted">
        Tu opinión nos ayuda a mejorar.
      </p>

      <h3>
        ${escapeHTML(experiencia.product_name || 'Producto')}
      </h3>

      <form id="apeopleSurveyForm">

        <label>¿Cómo calificas tu compra?</label>

        <div
          class="apeople-rating-selector"
          role="group"
          aria-label="Calificación del producto"
        >
          ${[1, 2, 3, 4, 5].map(numero => `
            <button
              type="button"
              class="apeople-rating-star"
              data-rating="${numero}"
              aria-label="${numero} de 5 estrellas"
              aria-pressed="false"
            >☆</button>
          `).join('')}
        </div>

        <p id="apeopleRatingLabel" class="muted">
          Selecciona una calificación
        </p>

        <label for="apeopleDeliverySpeed">
          ¿Cómo fue la rapidez de entrega?
        </label>

        <select id="apeopleDeliverySpeed" required>
          <option value="">Selecciona una opción</option>
          <option value="Muy rápida">Muy rápida</option>
          <option value="Normal">Normal</option>
          <option value="Demorada">Demorada</option>
        </select>

        <label for="apeopleProductCondition">
          ¿En qué estado recibiste el producto?
        </label>

        <select id="apeopleProductCondition" required>
          <option value="">Selecciona una opción</option>
          <option value="Excelente">Excelente</option>
          <option value="Bueno">Bueno</option>
          <option value="Regular">Regular</option>
          <option value="Malo">Malo</option>
        </select>

        <label for="apeopleExpectations">
          ¿Cumplió tus expectativas?
        </label>

        <select id="apeopleExpectations" required>
          <option value="">Selecciona una opción</option>
          <option value="true">Sí</option>
          <option value="false">No</option>
        </select>

        <label for="apeopleReviewText">
          Cuéntanos un poco más (opcional)
        </label>

        <textarea
          id="apeopleReviewText"
          rows="4"
          maxlength="1000"
          placeholder="¿Qué te gustó del producto?"
        ></textarea>

        <label class="apeople-anonymous-option">
          <input
            type="checkbox"
            id="apeopleAnonymous"
            checked
          >
          Mantener mi nombre en privado
        </label>

        <p class="muted">
          Si publicas de forma anónima, tu nombre
          aparecerá como Comprador verificado.
        </p>

        <p
          id="apeopleSurveyMessage"
          class="message"
          aria-live="polite"
        ></p>

        <button
          type="submit"
          class="primary-btn"
          id="apeopleSaveSurvey"
        >
          Guardar experiencia
        </button>

      </form>

    </div>
  `;

  document.body.appendChild(modal);

  const formulario = modal.querySelector(
    '#apeopleSurveyForm'
  );

  const mensaje = modal.querySelector(
    '#apeopleSurveyMessage'
  );

  const botonGuardar = modal.querySelector(
    '#apeopleSaveSurvey'
  );

  const estrellas = modal.querySelectorAll(
    '[data-rating]'
  );

  const etiquetas = [
    '',
    'Muy insatisfecho',
    'Insatisfecho',
    'Aceptable',
    'Muy bueno',
    'Excelente'
  ];

  let calificacion = 0;

  function actualizarEstrellas(valor) {
    calificacion = Number(valor) || 0;

    estrellas.forEach(estrella => {
      const seleccionada =
        Number(estrella.dataset.rating) <= calificacion;

      estrella.textContent =
        seleccionada ? '★' : '☆';

      estrella.classList.toggle(
        'selected',
        seleccionada
      );

      estrella.setAttribute(
        'aria-pressed',
        String(seleccionada)
      );
    });

    modal.querySelector(
      '#apeopleRatingLabel'
    ).textContent =
      etiquetas[calificacion] ||
      'Selecciona una calificación';
  }

  estrellas.forEach(estrella => {
    estrella.addEventListener('click', () => {
      actualizarEstrellas(estrella.dataset.rating);
    });
  });

  modal.querySelector('#apeopleCloseSurvey')
    .addEventListener('click', () => {
      modal.close();
    });

  modal.addEventListener('close', () => {
    modal.remove();
  });

  modal.showModal();

  // Recuperar una encuesta guardada anteriormente.

  if (experiencia.review_status === 'draft') {
    const controles = formulario.querySelectorAll(
      'button, input, select, textarea'
    );

    controles.forEach(control => {
      control.disabled = true;
    });

    mensaje.textContent =
      'Recuperando tu experiencia guardada...';

    try {
      const { data, error } = await supabaseClient.rpc(
        'cliente_mis_borradores_resenas'
      );

      if (error) throw error;

      const borrador = (data || []).find(
        item => item.sale_item_id === experiencia.sale_item_id
      );

      if (!borrador) {
        throw new Error('No se encontró el borrador.');
      }

      actualizarEstrellas(borrador.rating);

      modal.querySelector(
        '#apeopleDeliverySpeed'
      ).value = borrador.delivery_speed;

      modal.querySelector(
        '#apeopleProductCondition'
      ).value = borrador.product_condition;

      modal.querySelector(
        '#apeopleExpectations'
      ).value = String(borrador.met_expectations);

      modal.querySelector(
        '#apeopleReviewText'
      ).value = borrador.review_text || '';

      modal.querySelector(
        '#apeopleAnonymous'
      ).checked = Boolean(borrador.is_anonymous);

      controles.forEach(control => {
        control.disabled = false;
      });

      mensaje.textContent = '';

    } catch (error) {
      console.error('Error recuperando encuesta:', error);

      mensaje.textContent =
        'No se pudo recuperar tu experiencia. Cierra e intenta nuevamente.';

      return;
    }
  }

  // Guardar la encuesta en Supabase.

  formulario.addEventListener('submit', async event => {
    event.preventDefault();

    if (botonGuardar.disabled) return;

    if (calificacion < 1 || calificacion > 5) {
      mensaje.textContent =
        'Selecciona una calificación de 1 a 5 estrellas.';

      return;
    }

    botonGuardar.disabled = true;
    botonGuardar.textContent = 'Guardando...';

    mensaje.textContent = '';

    try {
      const { data, error } = await supabaseClient.rpc(
        'cliente_guardar_encuesta',
        {
          p_sale_item_id: experiencia.sale_item_id,

          p_rating: calificacion,

          p_delivery_speed: modal.querySelector(
            '#apeopleDeliverySpeed'
          ).value,

          p_product_condition: modal.querySelector(
            '#apeopleProductCondition'
          ).value,

          p_met_expectations: modal.querySelector(
            '#apeopleExpectations'
          ).value === 'true',

          p_review_text: modal.querySelector(
            '#apeopleReviewText'
          ).value.trim() || null,

          p_is_anonymous: modal.querySelector(
            '#apeopleAnonymous'
          ).checked
        }
      );

      if (error) throw error;

      if (!data) {
        throw new Error('No se confirmó la encuesta.');
      }

      experiencia.review_id = data;
      experiencia.review_status = 'draft';

      notify('Experiencia guardada correctamente.');

      modal.close();

      await cargarExperienciasAPeople();

    } catch (error) {
      console.error('Error guardando encuesta:', error);

      mensaje.textContent =
        'No se pudo guardar tu experiencia. Intenta nuevamente.';

    } finally {
      botonGuardar.disabled = false;
      botonGuardar.textContent = 'Guardar experiencia';
    }
  });
}



iniciarAplicacion();

// ==================================================
// SERVICE WORKER
// ==================================================

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .catch(error => {
        console.error(
          'Error del service worker:',
          error
        );
      });
  });
}