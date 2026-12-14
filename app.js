
const SUPABASE_URL = 'https://edazffbsoslkwprogdiv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_5BYHRIsSwOUJ0mm_O6HLIw_qJPDg5r2';

const BUCKET_NAME = 'productos';
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

// ELEMENTOS PRINCIPALES
const loginSection = document.getElementById('loginSection');
const registerSection = document.getElementById('registerSection');
const adminSection = document.getElementById('adminSection');
const customerSection = document.getElementById('customerSection');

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

const toast = document.getElementById('toast');

let currentImageUrl = '';
let previewObjectUrl = null;
let customerProducts = [];

// CARRITO
let carrito = new Map();
let enviandoPedido = false;

// MENSAJES
function notify(message) {
  if (!toast) return;

  toast.textContent = message;
  toast.classList.add('show');

  setTimeout(() => {
    toast.classList.remove('show');
  }, 3000);
}

// FORMATO DE DINERO
function money(value) {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0
  }).format(value || 0);
}

// MOSTRAR PANTALLAS
function ocultarTodasLasPantallas() {
  loginSection.hidden = true;
  registerSection.hidden = true;
  adminSection.hidden = true;
  customerSection.hidden = true;
}

function showLogin(message = '') {
  ocultarTodasLasPantallas();
  loginSection.hidden = false;
  loginMessage.textContent = message;
}

function showRegister() {
  ocultarTodasLasPantallas();
  registerSection.hidden = false;
  registerMessage.textContent = '';
}

function showAdmin() {
  ocultarTodasLasPantallas();
  adminSection.hidden = false;

  document.getElementById('connectionStatus').textContent = 'Conectada';

  cargarProductos();
}

function showCustomer(profile) {
  ocultarTodasLasPantallas();
  customerSection.hidden = false;

  customerName.textContent = profile.full_name || 'cliente';

  customerSearch.value = '';
  customerCategory.value = '';

  prepararInterfazCarrito();
  renderizarCarrito();
  cargarCatalogoClientes();
}

// CAMBIAR ENTRE INICIO Y REGISTRO
document.getElementById('showRegisterBtn')
  .addEventListener('click', showRegister);

document.getElementById('backToLoginBtn')
  .addEventListener('click', () => {
    registerForm.reset();
    showLogin();
  });

// REGISTRO DE CLIENTES
registerForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  registerBtn.disabled = true;
  registerMessage.textContent = 'Creando tu cuenta...';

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
      registerMessage.textContent = 'Completa todos los campos.';
      return;
    }

    if (password.length < 6) {
      registerMessage.textContent =
        'La contraseña debe tener al menos 6 caracteres.';
      return;
    }

    if (!/^\d+$/.test(cedula)) {
      registerMessage.textContent =
        'Escribe la cédula solamente con números.';
      return;
    }

    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: window.location.origin +
          window.location.pathname,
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

    registerMessage.textContent = 'Error: ' + message;

  } finally {
    registerBtn.disabled = false;
  }
});

// OBTENER PERFIL Y DIRIGIR SEGÚN EL ROL
async function dirigirSegunRol(user) {
  const { data: profile, error: profileError } = await supabaseClient
    .from('profiles')
    .select('full_name, role')
    .eq('id', user.id)
    .single();

  if (profileError || !profile) {
    await supabaseClient.auth.signOut();
    showLogin('No se encontró el perfil de esta cuenta. Contacta al administrador.');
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

// INICIAR SESIÓN
loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  loginMessage.textContent = 'Verificando acceso...';

  const submitButton = loginForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;

  try {
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      loginMessage.textContent =
        'No se pudo iniciar sesión. Verifica tu correo y contraseña. Si acabas de registrarte, confirma primero tu correo.';
      return;
    }

    await dirigirSegunRol(data.user);

  } catch (error) {
    console.error('Error al iniciar sesión:', error);
    loginMessage.textContent =
      'Ocurrió un error al iniciar sesión. Intenta nuevamente.';

  } finally {
    submitButton.disabled = false;
  }
});

// CERRAR SESIÓN GENERAL
async function cerrarSesion() {
  const { error } = await supabaseClient.auth.signOut();

  if (error) {
    notify('No se pudo cerrar la sesión.');
    return;
  }

  limpiarFormulario();
  customerProducts = [];
  customerCatalog.replaceChildren();
  carrito.clear();

  const cartSection = document.getElementById('customerCartSection');
  if (cartSection) cartSection.remove();

  showLogin('Sesión cerrada correctamente.');
}

// CERRAR SESIÓN DEL ADMINISTRADOR
document.getElementById('logoutBtn')
  .addEventListener('click', cerrarSesion);

// CERRAR SESIÓN DEL CLIENTE
document.getElementById('customerLogoutBtn')
  .addEventListener('click', cerrarSesion);

// MOSTRAR VISTA PREVIA DE IMAGEN
function mostrarImagen(url) {
  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }

  imagePreview.onerror = () => {
    imagePreview.hidden = true;
    productMessage.textContent =
      'No se pudo mostrar la fotografía guardada.';
  };

  imagePreview.onload = () => {
    productMessage.textContent = '';
  };

  if (url) {
    imagePreview.src = url;
    imagePreview.hidden = false;
  } else {
    imagePreview.removeAttribute('src');
    imagePreview.hidden = true;
  }
}

// SELECCIONAR FOTOGRAFÍA
productImage.addEventListener('change', () => {
  const file = productImage.files[0];

  if (!file) {
    mostrarImagen(currentImageUrl);
    return;
  }

  if (!file.type.startsWith('image/')) {
    productImage.value = '';
    productMessage.textContent = 'Selecciona una imagen válida.';
    mostrarImagen(currentImageUrl);
    return;
  }

  if (file.size > MAX_IMAGE_SIZE) {
    productImage.value = '';
    productMessage.textContent =
      'La imagen no puede superar los 5 MB.';
    mostrarImagen(currentImageUrl);
    return;
  }

  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
  }

  previewObjectUrl = URL.createObjectURL(file);

  imagePreview.onerror = () => {
    productMessage.textContent =
      'No se pudo mostrar la imagen seleccionada.';
  };

  imagePreview.onload = () => {
    productMessage.textContent = '';
  };

  imagePreview.src = previewObjectUrl;
  imagePreview.hidden = false;
});

// SUBIR FOTOGRAFÍA
async function subirImagen(file) {
  const extension = file.name.split('.').pop().toLowerCase();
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

// LIMPIAR FORMULARIO DE PRODUCTOS
function limpiarFormulario() {
  productForm.reset();

  document.getElementById('productId').value = '';
  document.getElementById('formTitle').textContent = 'Agregar producto';

  saveProductBtn.textContent = 'Guardar producto';

  currentImageUrl = '';
  productImage.value = '';

  mostrarImagen('');
  productMessage.textContent = '';
}

document.getElementById('cancelEditBtn')
  .addEventListener('click', limpiarFormulario);

// GUARDAR O ACTUALIZAR PRODUCTO MEDIANTE RPC
productForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  saveProductBtn.disabled = true;
  productMessage.textContent = 'Guardando producto...';

  try {
    const id = document.getElementById('productId').value;
    const file = productImage.files[0];

    const product = {
      name: document.getElementById('productName').value.trim(),
      category: document.getElementById('productCategory').value.trim(),
      description: document.getElementById('productDescription').value.trim(),
      purchase_price: Number(document.getElementById('purchasePrice').value),
      sale_price: Number(document.getElementById('salePrice').value),
      stock: Number(document.getElementById('productStock').value),
      image_url: currentImageUrl || null
    };

    if (
      !product.name ||
      !Number.isFinite(product.purchase_price) ||
      !Number.isFinite(product.sale_price) ||
      !Number.isInteger(product.stock) ||
      product.purchase_price < 0 ||
      product.sale_price < 0 ||
      product.stock < 0
    ) {
      productMessage.textContent = 'Revisa los datos del producto.';
      return;
    }

    if (file) {
      if (!file.type.startsWith('image/') || file.size > MAX_IMAGE_SIZE) {
        productMessage.textContent =
          'La imagen debe ser válida y no superar los 5 MB.';
        return;
      }

      productMessage.textContent = 'Subiendo fotografía...';
      product.image_url = await subirImagen(file);
    }

    productMessage.textContent = 'Guardando información...';

    let result;

    if (id) {
      result = await supabaseClient.rpc('admin_editar_producto', {
        p_id: id,
        p_name: product.name,
        p_category: product.category || null,
        p_description: product.description || null,
        p_purchase_price: product.purchase_price,
        p_sale_price: product.sale_price,
        p_stock: product.stock,
        p_image_url: product.image_url
      });

    } else {
      result = await supabaseClient.rpc('admin_crear_producto', {
        p_name: product.name,
        p_category: product.category || null,
        p_description: product.description || null,
        p_purchase_price: product.purchase_price,
        p_sale_price: product.sale_price,
        p_stock: product.stock,
        p_image_url: product.image_url
      });
    }

    if (result.error) throw result.error;

    notify(id
      ? 'Producto actualizado correctamente'
      : 'Producto agregado correctamente'
    );

    limpiarFormulario();
    await cargarProductos();

  } catch (error) {
    console.error('Error guardando producto:', error);
    productMessage.textContent = 'Error: ' + error.message;

  } finally {
    saveProductBtn.disabled = false;
  }
});

// CREAR TARJETA DE PRODUCTO ADMINISTRATIVO
function crearTarjeta(product) {
  const card = document.createElement('article');
  card.className = 'product-card';

  if (product.image_url) {
    const image = document.createElement('img');

    image.className = 'product-photo';
    image.alt = product.name;
    image.loading = 'eager';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';

    image.onerror = () => {
      image.hidden = true;

      const errorText = document.createElement('p');
      errorText.className = 'image-error';
      errorText.textContent = 'No se pudo mostrar la fotografía.';

      card.insertBefore(errorText, card.firstChild);
    };

    image.src = product.image_url;
    card.appendChild(image);

    const openLink = document.createElement('a');
    openLink.href = product.image_url;
    openLink.target = '_blank';
    openLink.rel = 'noopener noreferrer';
    openLink.textContent = 'Abrir fotografía';

    card.appendChild(openLink);

  } else {
    const noImage = document.createElement('p');
    noImage.className = 'image-error';
    noImage.textContent = 'Este producto no tiene fotografía.';
    card.appendChild(noImage);
  }

  const name = document.createElement('strong');
  name.textContent = product.name;

  const category = document.createElement('p');
  category.textContent = 'Categoría: ' + (product.category || 'Sin categoría');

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

// CONSULTAR INVENTARIO ADMINISTRATIVO
async function cargarProductos() {
  productList.textContent = 'Cargando productos...';

  const { data, error } = await supabaseClient
    .rpc('admin_obtener_productos');

  if (error) {
    productList.textContent =
      'Error al cargar el inventario: ' + error.message;

    console.error('Error en admin_obtener_productos:', error);
    return;
  }

  const productos = (data || []).sort((a, b) => {
    return new Date(b.created_at) - new Date(a.created_at);
  });

  document.getElementById('productCount').textContent =
    productos.length;

  productList.replaceChildren();

  if (!productos.length) {
    productList.textContent =
      'Todavía no tienes productos registrados.';
    return;
  }

  productos.forEach(product => {
    productList.appendChild(crearTarjeta(product));
  });
}

// EDITAR PRODUCTO
function editarProducto(product) {
  document.getElementById('productId').value = product.id;
  document.getElementById('productName').value = product.name;
  document.getElementById('productCategory').value = product.category || '';
  document.getElementById('productDescription').value =
    product.description || '';

  document.getElementById('purchasePrice').value = product.purchase_price;
  document.getElementById('salePrice').value = product.sale_price;
  document.getElementById('productStock').value = product.stock;

  currentImageUrl = product.image_url || '';
  productImage.value = '';

  mostrarImagen(currentImageUrl);

  document.getElementById('formTitle').textContent = 'Editar producto';
  saveProductBtn.textContent = 'Actualizar producto';

  productForm.scrollIntoView({ behavior: 'smooth' });
}

// DESACTIVAR PRODUCTO
async function desactivarProducto(product) {
  if (!confirm('¿Deseas desactivar este producto?')) return;

  const { error } = await supabaseClient.rpc(
    'admin_desactivar_producto',
    {
      p_id: product.id
    }
  );

  if (error) {
    console.error('Error desactivando producto:', error);
    notify('Error: ' + error.message);
    return;
  }

  notify('Producto desactivado');
  await cargarProductos();
}

// ACTUALIZAR INVENTARIO
document.getElementById('refreshProductsBtn')
  .addEventListener('click', cargarProductos);

// ==================================================
// CATÁLOGO DE CLIENTES Y CARRITO DE COMPRAS
// ==================================================

// ESTILOS DEL CARRITO
function prepararInterfazCarrito() {
  if (document.getElementById('customerCartSection')) return;

  const styles = document.createElement('style');

  styles.id = 'customerCartStyles';

  styles.textContent = `
    #customerCartSection {
      background: var(--panel);
      border: 1px solid var(--line);
      border-radius: 15px;
      padding: 16px;
      margin: 18px 0 22px;
    }

    #customerCartSection h2 {
      font-size: 19px;
      margin: 0 0 14px;
      color: var(--gold2);
    }

    .cart-empty {
      color: var(--muted);
      font-size: 13px;
      padding: 12px 0;
    }

    .cart-item {
      display: flex;
      gap: 11px;
      padding: 12px 0;
      border-bottom: 1px solid var(--line);
      align-items: center;
    }

    .cart-item img {
      width: 64px;
      height: 64px;
      object-fit: contain;
      background: #222;
      border-radius: 9px;
      flex-shrink: 0;
    }

    .cart-item-info {
      flex: 1;
      min-width: 0;
    }

    .cart-item-info strong {
      display: block;
      font-size: 13px;
      overflow-wrap: anywhere;
    }

    .cart-item-info small {
      display: block;
      color: var(--muted);
      font-size: 11px;
      margin-top: 5px;
    }

    .cart-controls {
      display: flex;
      align-items: center;
      gap: 7px;
      margin-top: 8px;
    }

    .cart-controls button,
    .cart-remove {
      border: 1px solid var(--line);
      background: var(--bg);
      color: var(--text);
      border-radius: 7px;
      min-width: 29px;
      min-height: 29px;
      cursor: pointer;
    }

    .cart-controls span {
      font-size: 12px;
      min-width: 15px;
      text-align: center;
    }

    .cart-remove {
      color: #ff7777;
      padding: 5px 8px;
      font-size: 11px;
    }

    .cart-total {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      padding: 16px 0;
      font-size: 15px;
      font-weight: 700;
    }

    #confirmOrderBtn {
      display: block;
      width: 100%;
      min-height: 48px;
      border: 0;
      border-radius: 10px;
      background: var(--gold);
      color: #17130a;
      font-size: 14px;
      font-weight: 800;
      cursor: pointer;
    }

    #confirmOrderBtn:disabled {
      opacity: .55;
      cursor: not-allowed;
    }

    .add-cart-btn {
      display: block;
      width: 100%;
      margin-top: 10px;
      padding: 11px 8px;
      border: 0;
      border-radius: 9px;
      background: var(--gold);
      color: #17130a;
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
    }

    .add-cart-btn:disabled {
      opacity: .5;
    }

    .cart-count {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--gold);
      color: #17130a;
      border-radius: 20px;
      min-width: 23px;
      height: 23px;
      padding: 0 6px;
      font-size: 11px;
      font-weight: 800;
      margin-left: 7px;
    }
  `;

  document.head.appendChild(styles);

  const section = document.createElement('section');

  section.id = 'customerCartSection';

  section.innerHTML = `
    <h2>
      Mi carrito
      <span id="cartCount" class="cart-count">0</span>
    </h2>

    <div id="cartItems">
      <p class="cart-empty">Todavía no has agregado productos.</p>
    </div>

    <div class="cart-total">
      <span>Total estimado:</span>
      <span id="cartTotal">$0</span>
    </div>

    <button type="button" id="confirmOrderBtn" disabled>
      Confirmar pedido
    </button>

    <p id="cartMessage" class="muted"></p>
  `;

  customerCatalog.parentElement.insertBefore(section, customerCatalog);

  section.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');

    if (!button) return;

    const action = button.dataset.action;
    const productId = button.dataset.id;

    if (action === 'increase') {
      cambiarCantidad(productId, 1);
    }

    if (action === 'decrease') {
      cambiarCantidad(productId, -1);
    }

    if (action === 'remove') {
      quitarDelCarrito(productId);
    }
  });

  section.querySelector('#confirmOrderBtn')
    .addEventListener('click', confirmarPedido);
}

// AGREGAR PRODUCTO AL CARRITO
function agregarAlCarrito(product) {
  const existente = carrito.get(product.id);

  if (existente) {
    existente.quantity += 1;
  } else {
    carrito.set(product.id, {
      product: product,
      quantity: 1
    });
  }

  renderizarCarrito();
  notify('Producto agregado al carrito');
}

// CAMBIAR CANTIDAD
function cambiarCantidad(productId, cambio) {
  const item = carrito.get(productId);

  if (!item) return;

  item.quantity += cambio;

  if (item.quantity <= 0) {
    carrito.delete(productId);
  }

  renderizarCarrito();
}

// QUITAR PRODUCTO
function quitarDelCarrito(productId) {
  carrito.delete(productId);
  renderizarCarrito();
  notify('Producto eliminado del carrito');
}

// DIBUJAR CARRITO
function renderizarCarrito() {
  const cartItems = document.getElementById('cartItems');
  const cartTotal = document.getElementById('cartTotal');
  const cartCount = document.getElementById('cartCount');
  const confirmButton = document.getElementById('confirmOrderBtn');

  if (!cartItems || !cartTotal || !cartCount || !confirmButton) return;

  cartItems.replaceChildren();

  let total = 0;
  let cantidadTotal = 0;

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

    total += subtotal;
    cantidadTotal += quantity;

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
    decrease.setAttribute('aria-label', 'Disminuir cantidad');

    const quantityText = document.createElement('span');
    quantityText.textContent = quantity;

    const increase = document.createElement('button');
    increase.type = 'button';
    increase.textContent = '+';
    increase.dataset.action = 'increase';
    increase.dataset.id = productId;
    increase.setAttribute('aria-label', 'Aumentar cantidad');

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

  cartTotal.textContent = money(total);
  cartCount.textContent = cantidadTotal;

  confirmButton.disabled = carrito.size === 0 || enviandoPedido;
}

// CONFIRMAR PEDIDO
async function confirmarPedido() {
  if (enviandoPedido || carrito.size === 0) return;

  const productosParaEnviar = Array.from(carrito.entries()).map(
    ([productId, item]) => ({
      product_id: productId,
      quantity: item.quantity
    })
  );

  const totalEstimado = Array.from(carrito.values()).reduce(
    (sum, item) =>
      sum + Number(item.product.sale_price) * item.quantity,
    0
  );

  const mensaje =
    `¿Seguro que deseas confirmar tu pedido?\n\n` +
    `Productos: ${productosParaEnviar.length}\n` +
    `Total estimado: ${money(totalEstimado)}\n\n` +
    `El pedido será enviado al administrador para su gestión.`;

  if (!confirm(mensaje)) return;

  const confirmButton = document.getElementById('confirmOrderBtn');
  const cartMessage = document.getElementById('cartMessage');

  enviandoPedido = true;
  confirmButton.disabled = true;
  confirmButton.textContent = 'Enviando pedido...';

  if (cartMessage) {
    cartMessage.textContent = 'Verificando disponibilidad y registrando pedido...';
  }

  try {
    const { data, error } = await supabaseClient.rpc(
      'confirmar_pedido_cliente',
      {
        p_productos: productosParaEnviar
      }
    );

    if (error) throw error;

    carrito.clear();
    renderizarCarrito();

    if (cartMessage) {
      cartMessage.textContent =
        '¡Tu pedido fue registrado correctamente!';
    }

    notify('¡Pedido confirmado correctamente!');

    console.log('Pedido registrado. Identificador:', data);

    await cargarCatalogoClientes();

  } catch (error) {
    console.error('Error confirmando pedido:', error);

    let mensajeError = error.message || 'No se pudo confirmar el pedido.';

    if (mensajeError.includes('Existencias insuficientes')) {
      mensajeError =
        'No hay suficientes existencias de uno de los productos. Actualiza el catálogo e inténtalo nuevamente.';
    } else if (mensajeError.includes('ya no está disponible')) {
      mensajeError =
        'Uno de los productos ya no está disponible. Actualiza el catálogo.';
    }

    if (cartMessage) {
      cartMessage.textContent = 'Error: ' + mensajeError;
    }

    notify('No se pudo confirmar el pedido');

  } finally {
    enviandoPedido = false;

    if (confirmButton) {
      confirmButton.disabled = carrito.size === 0;
      confirmButton.textContent = 'Confirmar pedido';
    }
  }
}

// CARGAR CATÁLOGO DE CLIENTES
async function cargarCatalogoClientes() {
  customerMessage.textContent = 'Cargando catálogo...';
  customerCatalog.replaceChildren();

  const { data, error } = await supabaseClient
    .from('catalogo_clientes')
    .select('id, name, description, category, sale_price, image_url')
    .order('name', { ascending: true });

  if (error) {
    console.error('Error cargando catálogo:', error);

    customerMessage.textContent =
      'No se pudo cargar el catálogo. Intenta nuevamente.';

    customerCatalog.textContent =
      'No fue posible consultar los productos.';

    return;
  }

  customerProducts = data || [];

  // Retirar del carrito los productos que ya no están disponibles
  const disponibles = new Set(customerProducts.map(product => product.id));

  for (const productId of carrito.keys()) {
    if (!disponibles.has(productId)) {
      carrito.delete(productId);
    }
  }

  cargarCategoriasClientes();
  mostrarProductosClientes();
  renderizarCarrito();

  customerMessage.textContent =
    `${customerProducts.length} producto(s) en nuestro catálogo.`;
}

// CARGAR CATEGORÍAS
function cargarCategoriasClientes() {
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

// CREAR TARJETA DEL CATÁLOGO DEL CLIENTE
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
    product.description || 'Consulta más información sobre este producto.';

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

// MOSTRAR Y FILTRAR PRODUCTOS DEL CLIENTE
function mostrarProductosClientes() {
  const search = customerSearch.value.trim().toLowerCase();
  const category = customerCategory.value;

  const filtrados = customerProducts.filter(product => {
    const name = (product.name || '').toLowerCase();
    const description = (product.description || '').toLowerCase();
    const productCategory = product.category || '';

    const coincideTexto =
      name.includes(search) || description.includes(search);

    const coincideCategoria =
      !category || productCategory === category;

    return coincideTexto && coincideCategoria;
  });

  customerCatalog.replaceChildren();

  if (!filtrados.length) {
    const empty = document.createElement('p');
    empty.className = 'customer-empty';
    empty.textContent = 'No encontramos productos con esa búsqueda.';
    customerCatalog.appendChild(empty);
    return;
  }

  filtrados.forEach(product => {
    customerCatalog.appendChild(crearTarjetaCliente(product));
  });
}

// EVENTOS DE BÚSQUEDA Y CATEGORÍAS
customerSearch.addEventListener('input', mostrarProductosClientes);
customerCategory.addEventListener('change', mostrarProductosClientes);

// CAMBIAR TEMA
document.getElementById('themeBtn').addEventListener('click', () => {
  document.body.classList.toggle('light');
});

// COMPROBAR SESIÓN EXISTENTE
async function iniciarAplicacion() {
  const { data, error } = await supabaseClient.auth.getSession();

  if (error || !data.session) {
    showLogin();
    return;
  }

  await dirigirSegunRol(data.session.user);
}

iniciarAplicacion();

// SERVICE WORKER
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .catch(error => console.error('Error del service worker:', error));
  });
}
