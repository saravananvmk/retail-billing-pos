import {
  calculateCartTotals,
  addOrUpdateCartItem,
  setCartItemQty,
  removeCartItem,
  createInvoice
} from './billing.js';

let cart = [];
let variantsCache = [];

const $ = (id) => document.getElementById(id);

function showStatus(msg, isError = false) {
  const bar = $('statusBar');
  bar.style.display = 'block';
  bar.style.background = isError ? '#fef2f2' : '#eef2ff';
  bar.style.color = isError ? '#991b1b' : '#1e3a8a';
  bar.textContent = msg;
}

function getShopSvc() {
  return window.ShopService || {};
}

function getInvSvc() {
  return window.InventoryService || {};
}

function getSupabaseClient() {
  return (
    window.AuthService?.client ||
    window.AuthService?.supabase ||
    window.supabaseClient ||
    window.supabase ||
    null
  );
}

function getCurrentShopId() {
  const svc = getShopSvc();
  const fromSvc = typeof svc.getActiveShopId === 'function' ? svc.getActiveShopId() : null;
  return (
    $('shopSelect').value ||
    fromSvc ||
    localStorage.getItem('retail_pos_active_shop_id') ||
    localStorage.getItem('active_shop_id') ||
    ''
  );
}

function setCurrentShopId(shopId) {
  if (!shopId) return;
  localStorage.setItem('retail_pos_active_shop_id', shopId);
  localStorage.setItem('active_shop_id', shopId);
  const svc = getShopSvc();
  if (typeof svc.setActiveShopId === 'function') {
    svc.setActiveShopId(shopId);
  }
}

async function callFirstAvailable(obj, methodNames, ...args) {
  for (const name of methodNames) {
    if (obj && typeof obj[name] === 'function') {
      return { called: true, value: await obj[name](...args) };
    }
  }
  return { called: false, value: undefined };
}

async function initShops() {
  try {
    const svc = getShopSvc();
    const res = await callFirstAvailable(svc, [
      'getUserShops',
      'loadShops',
      'listShops',
      'fetchShops',
      'getShops',
      'init'
    ]);

    let shops = [];
    if (Array.isArray(res.value)) {
      shops = res.value;
    } else if (Array.isArray(res.value?.shops)) {
      shops = res.value.shops;
    } else {
      const sb = getSupabaseClient();
      if (sb?.from) {
        const { data, error } = await sb.from('shops').select('*');
        if (error) throw error;
        shops = data || [];
      }
    }

    const select = $('shopSelect');
    select.innerHTML = '';

    const savedId = getCurrentShopId();
    for (const s of shops) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.shop_name || s.name || s.id;
      if (String(s.id) === String(savedId)) opt.selected = true;
      select.appendChild(opt);
    }

    if (select.value) {
      setCurrentShopId(select.value);
      await refreshInventory();
    } else {
      renderInventoryTable([]);
    }
  } catch (err) {
    showStatus(`Shop load error: ${err.message || err}`, true);
  }
}

async function handleCreateShop() {
  const shop_name = $('newShopName').value.trim();
  const phone = $('newShopPhone').value.trim();
  const address = $('newShopAddress').value.trim();
  const gstin = $('newShopGstin').value.trim();

  if (!shop_name) {
    showStatus('Shop name enter pannunga.', true);
    return;
  }

  showStatus('Creating shop...');

  try {
    const svc = getShopSvc();
    const payload = { shop_name, name: shop_name, phone, address, gstin };
    const res = await callFirstAvailable(
      svc,
      ['createShop', 'addShop', 'saveShop', 'insertShop'],
      payload
    );

    let created = res.value;

    if (!res.called || !created) {
      const sb = getSupabaseClient();
      if (!sb?.auth || !sb?.from) {
        throw new Error('ShopService method kidaikkavillai matrum Supabase client illai.');
      }

      const { data: sessionData, error: sessErr } = await sb.auth.getSession();
      if (sessErr) throw sessErr;
      const userId = sessionData?.session?.user?.id;
      if (!userId) {
        throw new Error('Active user session illai. Mudhalla login panni try pannunga.');
      }

      const { data, error } = await sb
        .from('shops')
        .insert({
          owner_id: userId,
          shop_name,
          phone: phone || null,
          address: address || null,
          gstin: gstin || null
        })
        .select()
        .single();

      if (error) throw error;
      created = data;
    }

    const createdId = created?.id || created?.shop?.id || created?.data?.id;
    if (createdId) setCurrentShopId(createdId);

    $('newShopName').value = '';
    $('newShopPhone').value = '';
    $('newShopAddress').value = '';
    $('newShopGstin').value = '';

    await initShops();
    showStatus(`Shop created: ${shop_name}`);
  } catch (err) {
    showStatus(`Create shop error: ${err.message || err}`, true);
  }
}

async function refreshInventory() {
  const shopId = getCurrentShopId();
  if (!shopId) return;

  try {
    const svc = getInvSvc();
    const res = await callFirstAvailable(
      svc,
      ['listVariants', 'getVariants', 'getInventory', 'listInventory', 'loadInventory'],
      shopId
    );

    variantsCache = Array.isArray(res.value)
      ? res.value
      : Array.isArray(res.value?.variants)
      ? res.value.variants
      : Array.isArray(res.value?.items)
      ? res.value.items
      : [];

    renderInventoryTable(variantsCache);
  } catch (err) {
    showStatus(`Inventory load error: ${err.message || err}`, true);
  }
}

function renderInventoryTable(rows) {
  const container = $('inventoryList');
  if (!rows.length) {
    container.innerHTML = '<p style="font-size:13px;color:#6b7280;">No variants found for selected shop.</p>';
    return;
  }

  container.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Item</th>
          <th>Var</th>
          <th>Code</th>
          <th>₹</th>
          <th>Stk</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        ${rows.slice(0, 25).map((v) => {
          const title = v.product_name || v.products?.name || v.name || 'Item';
          const varLabel = [v.size, v.color].filter(Boolean).join('/');
          const code = v.barcode || v.sku || '-';
          return `
            <tr>
              <td>${title}</td>
              <td>${varLabel || '-'}</td>
              <td>${code}</td>
              <td>₹${Number(v.selling_price || v.price || 0).toFixed(2)}</td>
              <td>${v.stock_qty ?? v.stock ?? 0}</td>
              <td><button type="button" data-add-var="${v.id}">+ Cart</button></td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>
  `;

  container.querySelectorAll('[data-add-var]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = variantsCache.find((x) => String(x.id) === String(btn.dataset.addVar));
      if (found) {
        const normalized = {
          ...found,
          product_name: found.product_name || found.products?.name || found.name,
          selling_price: Number(found.selling_price ?? found.price ?? 0)
        };
        cart = addOrUpdateCartItem(cart, normalized, 1);
        renderCart();
      }
    });
  });
}

async function handleBarcodeLookup() {
  const code = $('barcodeInput').value.trim();
  if (!code) return showStatus('Barcode or SKU enter pannunga.', true);

  try {
    const svc = getInvSvc();
    const shopId = getCurrentShopId();
    const res = await callFirstAvailable(
      svc,
      ['getVariantByBarcode', 'findByBarcode', 'lookupBarcode'],
      code,
      shopId
    );

    let variant = res.value;
    if (!variant) {
      variant = variantsCache.find(
        (v) =>
          String(v.barcode || '').toLowerCase() === code.toLowerCase() ||
          String(v.sku || '').toLowerCase() === code.toLowerCase()
      );
    }

    if (!variant) return showStatus(`No variant found for code: ${code}`, true);

    cart = addOrUpdateCartItem(
      cart,
      {
        ...variant,
        product_name: variant.product_name || variant.products?.name || variant.name,
        selling_price: Number(variant.selling_price ?? variant.price ?? 0)
      },
      1
    );
    $('barcodeInput').value = '';
    renderCart();
    showStatus(`Added to cart: ${variant.product_name || variant.name || code}`);
  } catch (err) {
    showStatus(`Lookup error: ${err.message || err}`, true);
  }
}

async function handleAddVariant() {
  const shop_id = getCurrentShopId();
  if (!shop_id) return showStatus('First select or create a shop.', true);

  const payload = {
    shop_id,
    product_name: $('prodName').value.trim(),
    category: $('prodCategory').value.trim(),
    size: $('varSize').value.trim(),
    color: $('varColor').value.trim(),
    barcode: $('varBarcode').value.trim(),
    sku: $('varBarcode').value.trim(),
    purchase_price: Number($('varPurchase').value || 0),
    selling_price: Number($('varSelling').value || 0),
    stock_qty: Number($('varStock').value || 0)
  };

  if (!payload.product_name || !payload.selling_price) {
    return showStatus('Product name and selling price required.', true);
  }

  try {
    const svc = getInvSvc();
    const res = await callFirstAvailable(
      svc,
      ['addProductVariant', 'saveVariant', 'createVariant', 'addVariant'],
      payload
    );
    if (!res.value) throw new Error('InventoryService add/save variant method kidaikkavillai.');

    $('prodName').value = '';
    $('varSize').value = '';
    $('varColor').value = '';
    $('varBarcode').value = '';
    $('varPurchase').value = '';
    $('varSelling').value = '';
    $('varStock').value = '';

    await refreshInventory();
    showStatus('Variant saved to inventory.');
  } catch (err) {
    showStatus(`Save variant error: ${err.message || err}`, true);
  }
}

function renderCart() {
  const tbody = $('cartBody');
  if (!cart.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="color:#6b7280;">Cart is empty.</td></tr>';
  } else {
    tbody.innerHTML = cart
      .map((item) => {
        const label = [item.name, item.size, item.color].filter(Boolean).join(' · ');
        const lineTotal = (Number(item.qty) * Number(item.selling_price)).toFixed(2);
        return `
          <tr>
            <td>${label}</td>
            <td>
              <input type="number" min="1" value="${item.qty}" data-qty-id="${item.variant_id}" style="width:62px;padding:4px;" />
            </td>
            <td>₹${Number(item.selling_price).toFixed(2)}</td>
            <td>₹${lineTotal}</td>
            <td><button type="button" class="danger" data-del-id="${item.variant_id}">X</button></td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-qty-id]').forEach((inp) => {
      inp.addEventListener('change', () => {
        cart = setCartItemQty(cart, inp.dataset.qtyId, Number(inp.value));
        renderCart();
      });
    });

    tbody.querySelectorAll('[data-del-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cart = removeCartItem(cart, btn.dataset.delId);
        renderCart();
      });
    });
  }

  const discount = Number($('discountInput').value || 0);
  const gstRate = Number($('gstInput').value || 0);
  const t = calculateCartTotals(cart, discount, gstRate);

  $('subtotalVal').textContent = t.subtotal.toFixed(2);
  $('discountVal').textContent = t.discountAmount.toFixed(2);
  $('gstRateVal').textContent = t.gstRate;
  $('gstVal').textContent = t.gstAmount.toFixed(2);
  $('grandTotalVal').textContent = t.grandTotal.toFixed(2);
}

async function handleCheckout() {
  try {
    setCurrentShopId(getCurrentShopId());
    const result = await createInvoice({
      items: cart,
      discountAmount: Number($('discountInput').value || 0),
      gstRate: Number($('gstInput').value || 0),
      paymentMode: $('paymentMode').value,
      customerPhone: $('customerPhone').value.trim()
    });
    cart = [];
    $('customerPhone').value = '';
    $('discountInput').value = '0';
    renderCart();
    await refreshInventory();
    showStatus(`Invoice created! Grand Total: ₹${result.totals.grandTotal.toFixed(2)}`);
  } catch (err) {
    showStatus(`Billing error: ${err.message || err}`, true);
  }
}

$('shopSelect').addEventListener('change', async (e) => {
  setCurrentShopId(e.target.value);
  await refreshInventory();
});
$('refreshShopsBtn').addEventListener('click', initShops);
$('createShopBtn').addEventListener('click', handleCreateShop);
$('loadInventoryBtn').addEventListener('click', refreshInventory);
$('scanLookupBtn').addEventListener('click', handleBarcodeLookup);
$('barcodeInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') handleBarcodeLookup();
});
$('addVariantBtn').addEventListener('click', handleAddVariant);
$('discountInput').addEventListener('input', renderCart);
$('gstInput').addEventListener('input', renderCart);
$('checkoutBtn').addEventListener('click', handleCheckout);

renderCart();
initShops();
