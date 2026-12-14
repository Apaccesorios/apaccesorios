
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

    image.onload = () => {
      console.log('Fotografía cargada:', product.name);
    };

    image.onerror = () => {
      console.error('No se pudo cargar:', product.image_url);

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

    customerCatalog.innerHTML =
      '<p class="customer-empty">No fue posible consultar los productos.</p>';

    return;
  }

  customerProducts = data || [];

  cargarCategoriasClientes();
  mostrarProductosClientes();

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

  info.append(name, category, description, price);
  card.appendChild(info);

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

// ACTUALIZAR INVENTARIO
document.getElementById('refreshProductsBtn')
  .addEventListener('click', cargarProductos);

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
