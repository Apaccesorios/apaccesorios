
const SUPABASE_URL = 'https://edazffbsoslkwprogdiv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_5BYHRIsSwOUJ0mm_O6HLIw_qJPDg5r2';

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

// Elementos principales
const loginSection = document.getElementById('loginSection');
const adminSection = document.getElementById('adminSection');
const loginForm = document.getElementById('loginForm');
const loginMessage = document.getElementById('loginMessage');
const productForm = document.getElementById('productForm');
const productList = document.getElementById('productList');
const productMessage = document.getElementById('productMessage');

// Avisos
const toast = document.getElementById('toast');

function notify(message) {
  if (!toast) return;

  toast.textContent = message;
  toast.classList.add('show');

  setTimeout(() => toast.classList.remove('show'), 3000);
}

// Formato de dinero colombiano
function money(value) {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0
  }).format(value || 0);
}

// Mostrar pantalla de acceso
function showLogin(message = '') {
  loginSection.hidden = false;
  adminSection.hidden = true;
  loginMessage.textContent = message;
}

// Mostrar administración
function showAdmin() {
  loginSection.hidden = true;
  adminSection.hidden = false;
  document.getElementById('connectionStatus').textContent = 'Conectada';
  cargarProductos();
}

// Inicio de sesión
loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  loginMessage.textContent = 'Verificando acceso...';

  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;

  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    loginMessage.textContent = 'No se pudo iniciar sesión: ' + error.message;
    return;
  }

  const { data: profile, error: profileError } = await supabaseClient
    .from('profiles')
    .select('full_name, role')
    .eq('id', data.user.id)
    .single();

  if (profileError || !profile || profile.role !== 'admin') {
    await supabaseClient.auth.signOut();
    showLogin('Esta cuenta no tiene permisos de administrador.');
    return;
  }

  notify('Bienvenido a AP ACCESORIOS');
  showAdmin();
});

// Cerrar sesión
document.getElementById('logoutBtn').addEventListener('click', async () => {
  const { error } = await supabaseClient.auth.signOut();

  if (error) {
    notify('No se pudo cerrar la sesión');
    return;
  }

  productForm.reset();
  showLogin('Sesión cerrada correctamente.');
});

// Limpiar formulario
function limpiarFormulario() {
  productForm.reset();
  document.getElementById('productId').value = '';
  document.getElementById('formTitle').textContent = 'Agregar producto';
  document.getElementById('saveProductBtn').textContent = 'Guardar producto';
  productMessage.textContent = '';
}

document.getElementById('cancelEditBtn').addEventListener('click', limpiarFormulario);

// Guardar producto
productForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  productMessage.textContent = 'Guardando producto...';

  const id = document.getElementById('productId').value;

  const product = {
    name: document.getElementById('productName').value.trim(),
    category: document.getElementById('productCategory').value.trim(),
    description: document.getElementById('productDescription').value.trim(),
    purchase_price: Number(document.getElementById('purchasePrice').value),
    sale_price: Number(document.getElementById('salePrice').value),
    stock: Number(document.getElementById('productStock').value),
    active: true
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

  let result;

  if (id) {
    result = await supabaseClient
      .from('products')
      .update(product)
      .eq('id', id);
  } else {
    result = await supabaseClient
      .from('products')
      .insert(product);
  }

  if (result.error) {
    productMessage.textContent = 'Error: ' + result.error.message;
    return;
  }

  productMessage.textContent = 'Producto guardado correctamente.';
  notify('Producto guardado');
  limpiarFormulario();
  cargarProductos();
});

// Consultar inventario
async function cargarProductos() {
  productList.textContent = 'Cargando productos...';

  const { data, error } = await supabaseClient
    .from('products')
    .select('*')
    .eq('active', true)
    .order('created_at', { ascending: false });

  if (error) {
    productList.textContent = 'Error al cargar: ' + error.message;
    return;
  }

  document.getElementById('productCount').textContent = data.length;

  productList.replaceChildren();

  if (data.length === 0) {
    productList.textContent = 'Todavía no tienes productos registrados.';
    return;
  }

  data.forEach(product => {
    const card = document.createElement('article');
    card.className = 'metric';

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

    card.append(name, category, price, cost, stock, editButton, deleteButton);
    productList.appendChild(card);
  });
}

// Editar producto
function editarProducto(product) {
  document.getElementById('productId').value = product.id;
  document.getElementById('productName').value = product.name;
  document.getElementById('productCategory').value = product.category || '';
  document.getElementById('productDescription').value = product.description || '';
  document.getElementById('purchasePrice').value = product.purchase_price;
  document.getElementById('salePrice').value = product.sale_price;
  document.getElementById('productStock').value = product.stock;

  document.getElementById('formTitle').textContent = 'Editar producto';
  document.getElementById('saveProductBtn').textContent = 'Actualizar producto';

  productForm.scrollIntoView({ behavior: 'smooth' });
}

// Desactivar producto sin borrar su historial
async function desactivarProducto(product) {
  if (!confirm('¿Deseas desactivar este producto?')) return;

  const { error } = await supabaseClient
    .from('products')
    .update({ active: false })
    .eq('id', product.id);

  if (error) {
    notify('Error: ' + error.message);
    return;
  }

  notify('Producto desactivado');
  cargarProductos();
}

// Actualizar inventario
document.getElementById('refreshProductsBtn')
  .addEventListener('click', cargarProductos);

// Cambio de tema
document.getElementById('themeBtn').addEventListener('click', () => {
  document.body.classList.toggle('light');
});

// Comprobar sesión existente
async function iniciarAplicacion() {
  const { data, error } = await supabaseClient.auth.getSession();

  if (error || !data.session) {
    showLogin();
    return;
  }

  const { data: profile, error: profileError } = await supabaseClient
    .from('profiles')
    .select('role')
    .eq('id', data.session.user.id)
    .single();

  if (profileError || !profile || profile.role !== 'admin') {
    await supabaseClient.auth.signOut();
    showLogin('Inicia sesión con una cuenta administradora.');
    return;
  }

  showAdmin();
}

iniciarAplicacion();


