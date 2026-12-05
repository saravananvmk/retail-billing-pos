(function () {
  const LOCAL_INVENTORY_PREFIX = 'retail_pos_inv_';

  function getStorageKey(shopId) {
    return LOCAL_INVENTORY_PREFIX + (shopId || 'default');
  }

  const InventoryService = {
    activeFilter: '',
    editingId: null,

    /**
     * Retrieve the active shop ID from ShopService or ShopStore
     * @returns {string|null}
     */
    getActiveShopId() {
      if (window.ShopService && typeof window.ShopService.getActiveShopId === 'function') {
        const id = window.ShopService.getActiveShopId();
        if (id) return String(id);
      }
      if (window.ShopStore && window.ShopStore.state && window.ShopStore.state.shop) {
        return String(window.ShopStore.state.shop.id);
      }
      return localStorage.getItem('retail_pos_active_shop_id') || null;
    },

    /**
     * Load local garment inventory cache for shop
     * @param {string} [shopId]
     * @returns {{products: Array, variants: Array}}
     */
    getLocalData(shopId) {
      const sid = shopId || this.getActiveShopId();
      if (!sid) return { products: [], variants: [] };
      try {
        const raw = localStorage.getItem(getStorageKey(sid));
        if (raw) {
          const parsed = JSON.parse(raw);
          return {
            products: Array.isArray(parsed.products) ? parsed.products : [],
            variants: Array.isArray(parsed.variants) ? parsed.variants : []
          };
        }
      } catch (e) {
        console.warn('Error reading local inventory cache:', e);
      }
      return { products: [], variants: [] };
    },

    /**
     * Save local garment inventory cache for shop
     * @param {{products: Array, variants: Array}} data
     * @param {string} [shopId]
     */
    saveLocalData(data, shopId) {
      const sid = shopId || this.getActiveShopId();
      if (!sid) return;
      localStorage.setItem(getStorageKey(sid), JSON.stringify(data));
      this.syncToShopStore(data.variants);
    },

    /**
     * Keep ShopStore.state.items synchronized for BillingModule
     * @param {Array} variants
     */
    syncToShopStore(variants) {
      if (!window.ShopStore || !window.ShopStore.state) return;
      const items = (variants || []).map(v => {
        const label = [v.name || v.product_name, v.size ? `Size:${v.size}` : '', v.color ? `Color:${v.color}` : '']
          .filter(Boolean)
          .join(' - ');
        return {
          id: v.id,
          product_id: v.product_id,
          name: label,
          product_name: v.name || v.product_name,
          size: v.size || '',
          color: v.color || '',
          barcode: v.barcode || '',
          sku: v.barcode || '',
          purchase_price: Number(v.purchase_price) || 0,
          selling_price: Number(v.selling_price) || 0,
          price: Number(v.selling_price) || 0,
          stock: Number(v.stock_qty) || 0,
          stock_qty: Number(v.stock_qty) || 0
        };
      });
      window.ShopStore.state.items = items;
      window.ShopStore.persistLocal();
    },

    /**
     * List products for the active shop
     * @param {string} [shopId]
     * @returns {Promise<Array>}
     */
    async listProducts(shopId) {
      const sid = shopId || this.getActiveShopId();
      const local = this.getLocalData(sid);
      const sb = window.AuthService?.client;
      if (!sb || !sid) return local.products;

      try {
        const { data, error } = await sb
          .from('products')
          .select('*')
          .eq('shop_id', sid)
          .order('name', { ascending: true });
        if (!error && Array.isArray(data)) {
          local.products = data;
          this.saveLocalData(local, sid);
          return data;
        }
      } catch (e) {
        console.warn('listProducts remote fetch error, using local:', e.message);
      }
      return local.products;
    },

    /**
     * Add or update a product
     * @param {Object} productData
     * @returns {Promise<Object>}
     */
    async saveProduct(productData) {
      const sid = productData.shop_id || this.getActiveShopId();
      if (!sid) throw new Error('Active shop_id required');
      const name = String(productData.name || '').trim();
      if (!name) throw new Error('Product name is required');

      const local = this.getLocalData(sid);
      let product = productData.id ? local.products.find(p => String(p.id) === String(productData.id)) : null;
      const now = new Date().toISOString();

      if (product) {
        product.name = name;
        product.category = productData.category || product.category || 'Garments';
        product.updated_at = now;
      } else {
        product = {
          id: productData.id || ('prod_' + Date.now()),
          shop_id: sid,
          name: name,
          category: productData.category || 'Garments',
          created_at: now,
          updated_at: now
        };
        local.products.push(product);
      }

      this.saveLocalData(local, sid);

      const sb = window.AuthService?.client;
      if (sb) {
        try {
          const { data, error } = await sb
            .from('products')
            .upsert([product], { onConflict: 'id' })
            .select()
            .single();
          if (!error && data) {
            product = data;
          }
        } catch (e) {
          console.warn('Cloud saveProduct error:', e.message);
        }
      }
      return product;
    },

    /**
     * List garment variants for shop with filters
     * @param {Object} [filter]
     * @returns {Promise<Array>}
     */
    async listVariants(filter = {}) {
      const sid = filter.shop_id || this.getActiveShopId();
      const local = this.getLocalData(sid);
      const sb = window.AuthService?.client;

      if (sb && sid) {
        try {
          let query = sb
            .from('product_variants')
            .select('*')
            .eq('shop_id', sid);

          if (filter.product_id) {
            query = query.eq('product_id', filter.product_id);
          }
          const { data, error } = await query.order('id', { ascending: false });
          if (!error && Array.isArray(data)) {
            local.variants = data;
            this.saveLocalData(local, sid);
            return data;
          }
        } catch (e) {
          console.warn('listVariants remote fetch error, using local:', e.message);
        }
      }

      let result = local.variants;
      if (filter.product_id) {
        result = result.filter(v => String(v.product_id) === String(filter.product_id));
      }
      return result;
    },

    /**
     * Add or update a garment variant
     * Fields: size, color, barcode, purchase_price, selling_price, stock_qty
     * @param {Object} variantData
     * @returns {Promise<Object>}
     */
    async saveVariant(variantData) {
      const sid = variantData.shop_id || this.getActiveShopId();
      if (!sid) throw new Error('Active shop_id required');

      const local = this.getLocalData(sid);
      const id = variantData.id || Date.now();
      const now = new Date().toISOString();

      const variant = {
        id: id,
        shop_id: sid,
        product_id: variantData.product_id || null,
        name: String(variantData.name || variantData.product_name || 'Garment').trim(),
        product_name: String(variantData.product_name || variantData.name || 'Garment').trim(),
        size: String(variantData.size || '').trim().toUpperCase(),
        color: String(variantData.color || '').trim(),
        barcode: String(variantData.barcode || '').trim(),
        sku: String(variantData.barcode || '').trim(),
        purchase_price: parseFloat(variantData.purchase_price) || 0,
        selling_price: parseFloat(variantData.selling_price || variantData.price) || 0,
        stock_qty: parseInt(variantData.stock_qty !== undefined ? variantData.stock_qty : variantData.stock, 10) || 0,
        updated_at: now
      };

      const idx = local.variants.findIndex(v => String(v.id) === String(id));
      if (idx >= 0) {
        local.variants[idx] = { ...local.variants[idx], ...variant };
      } else {
        local.variants.unshift(variant);
      }

      this.saveLocalData(local, sid);

      // Cloud Sync (Supabase)
      const sb = window.AuthService?.client;
      if (sb) {
        try {
          await sb.from('product_variants').upsert([variant], { onConflict: 'id' });
          if (window.ShopStore && typeof window.ShopStore.setBadge === 'function') {
            window.ShopStore.setBadge('Cloud OK');
          }
        } catch (e) {
          console.warn('saveVariant remote upsert error:', e.message);
          // Fallback to legacy items table if product_variants is not yet migrated
          try {
            await sb.from('items').upsert([{
              id: variant.id,
              shop_id: sid,
              name: `${variant.name} (${variant.size} ${variant.color})`.trim(),
              price: variant.selling_price,
              stock: variant.stock_qty
            }], { onConflict: 'id' });
          } catch (_err) {}
        }
      }

      return variant;
    },

    /**
     * Delete a garment variant
     * @param {string|number} id
     * @returns {Promise<boolean>}
     */
    async deleteVariant(id) {
      const sid = this.getActiveShopId();
      if (!sid) return false;

      const local = this.getLocalData(sid);
      local.variants = local.variants.filter(v => String(v.id) !== String(id));
      this.saveLocalData(local, sid);

      const sb = window.AuthService?.client;
      if (sb) {
        try {
          await sb.from('product_variants').delete().eq('id', id).eq('shop_id', sid);
          await sb.from('items').delete().eq('id', id).eq('shop_id', sid);
        } catch (e) {
          console.warn('deleteVariant cloud error:', e.message);
        }
      }
      return true;
    },

    /**
     * Lookup exact garment variant by barcode or SKU for the active shop
     * @param {string} barcode
     * @param {string} [shopId]
     * @returns {Promise<Object|null>}
     */
    async getVariantByBarcode(barcode, shopId) {
      if (!barcode) return null;
      const code = String(barcode).trim();
      if (!code) return null;

      const sid = shopId || this.getActiveShopId();
      if (!sid) return null;

      // 1. Search local memory/cache first for instant performance
      const local = this.getLocalData(sid);
      const foundLocal = local.variants.find(v =>
        String(v.barcode || '').trim().toLowerCase() === code.toLowerCase() ||
        String(v.sku || '').trim().toLowerCase() === code.toLowerCase()
      );
      if (foundLocal) return foundLocal;

      // 2. Fallback query to Supabase
      const sb = window.AuthService?.client;
      if (sb) {
        try {
          const { data, error } = await sb
            .from('product_variants')
            .select('*')
            .eq('shop_id', sid)
            .or(`barcode.eq.${code},sku.eq.${code}`)
            .limit(1);

          if (!error && Array.isArray(data) && data.length > 0) {
            const item = data[0];
            // cache it locally
            local.variants.unshift(item);
            this.saveLocalData(local, sid);
            return item;
          }
        } catch (e) {
          console.warn('getVariantByBarcode cloud lookup failed:', e.message);
        }
      }

      return null;
    },

    /**
     * Adjust stock quantity (+ or -) after sales or returns
     * @param {string|number} variantId
     * @param {number} delta
     * @returns {Promise<Object|null>}
     */
    async adjustStock(variantId, delta) {
      const sid = this.getActiveShopId();
      const local = this.getLocalData(sid);
      const variant = local.variants.find(v => String(v.id) === String(variantId));
      if (!variant) return null;

      variant.stock_qty = Math.max(0, (Number(variant.stock_qty) || 0) + Number(delta));
      this.saveLocalData(local, sid);

      const sb = window.AuthService?.client;
      if (sb) {
        try {
          await sb
            .from('product_variants')
            .update({ stock_qty: variant.stock_qty, updated_at: new Date().toISOString() })
            .eq('id', variant.id)
            .eq('shop_id', sid);
        } catch (e) {
          console.warn('Stock adjustment cloud error:', e.message);
        }
      }
      return variant;
    },

    /**
     * UI Helper: Save button handler for garment variant form
     */
    async saveItem() {
      const nameInput = document.getElementById('itemName');
      const sizeInput = document.getElementById('itemSize');
      const colorInput = document.getElementById('itemColor');
      const barcodeInput = document.getElementById('itemBarcode');
      const purchaseInput = document.getElementById('itemPurchasePrice');
      const priceInput = document.getElementById('itemPrice');
      const stockInput = document.getElementById('itemStock');
      const editIdInput = document.getElementById('editingVariantId');

      const name = nameInput ? nameInput.value.trim() : '';
      const size = sizeInput ? sizeInput.value.trim() : '';
      const color = colorInput ? colorInput.value.trim() : '';
      const barcode = barcodeInput ? barcodeInput.value.trim() : '';
      const purchasePrice = purchaseInput ? parseFloat(purchaseInput.value) : 0;
      const sellingPrice = priceInput ? parseFloat(priceInput.value) : 0;
      const stock = stockInput ? parseInt(stockInput.value, 10) : 0;
      const editingId = editIdInput ? editIdInput.value.trim() : '';

      if (!name) return alert('Enter product / garment name');
      if (isNaN(sellingPrice) || sellingPrice <= 0) return alert('Enter valid selling price');
      if (isNaN(stock) || stock < 0) return alert('Enter valid stock quantity');

      const sid = this.getActiveShopId();
      if (!sid) return alert('Please select or create an active shop first');

      // Create or update base product
      const product = await this.saveProduct({ name, shop_id: sid });

      const variantData = {
        id: editingId ? (isNaN(editingId) ? editingId : Number(editingId)) : Date.now(),
        shop_id: sid,
        product_id: product.id,
        name: name,
        product_name: name,
        size: size,
        color: color,
        barcode: barcode || (product.id + '-' + (size || 'STD') + '-' + (color || 'DEF')),
        purchase_price: isNaN(purchasePrice) ? 0 : purchasePrice,
        selling_price: sellingPrice,
        stock_qty: stock
      };

      await this.saveVariant(variantData);
      this.cancelEdit();
      this.render();
      if (window.AppController && typeof window.AppController.renderAll === 'function') {
        window.AppController.renderAll();
      }
    },

    /**
     * UI Helper: Populate form for editing existing variant
     * @param {string|number} id
     */
    editVariant(id) {
      const sid = this.getActiveShopId();
      const local = this.getLocalData(sid);
      const v = local.variants.find(item => String(item.id) === String(id));
      if (!v) return;

      const setValue = (elementId, val) => {
        const el = document.getElementById(elementId);
        if (el) el.value = val !== undefined && val !== null ? val : '';
      };

      setValue('itemName', v.name || v.product_name);
      setValue('itemSize', v.size);
      setValue('itemColor', v.color);
      setValue('itemBarcode', v.barcode);
      setValue('itemPurchasePrice', v.purchase_price || '');
      setValue('itemPrice', v.selling_price || v.price);
      setValue('itemStock', v.stock_qty !== undefined ? v.stock_qty : v.stock);
      setValue('editingVariantId', v.id);

      const btnSave = document.getElementById('btnSaveItem');
      if (btnSave) btnSave.textContent = 'Update Variant';
      const btnCancel = document.getElementById('btnCancelEdit');
      if (btnCancel) btnCancel.classList.remove('hidden');
    },

    /**
     * UI Helper: Reset the input form
     */
    cancelEdit() {
      const reset = (id) => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      };
      reset('itemName');
      reset('itemSize');
      reset('itemColor');
      reset('itemBarcode');
      reset('itemPurchasePrice');
      reset('itemPrice');
      reset('itemStock');
      reset('editingVariantId');

      const btnSave = document.getElementById('btnSaveItem');
      if (btnSave) btnSave.textContent = 'Save Variant';
      const btnCancel = document.getElementById('btnCancelEdit');
      if (btnCancel) btnCancel.classList.add('hidden');
    },

    /**
     * UI Helper: Delete variant wrapper
     * @param {string|number} id
     */
    async deleteItem(id) {
      if (!confirm('Are you sure you want to delete this variant?')) return;
      await this.deleteVariant(id);
      this.render();
      if (window.AppController && typeof window.AppController.renderAll === 'function') {
        window.AppController.renderAll();
      }
    },

    /**
     * UI Helper: Live search filter on inventory table
     * @param {string} query
     */
    onSearch(query) {
      this.activeFilter = String(query || '').trim().toLowerCase();
      this.render();
    },

    /**
     * Render inventory table rows
     */
    render() {
      const tbody = document.getElementById('inventoryBody');
      if (!tbody) return;

      const sid = this.getActiveShopId();
      const local = this.getLocalData(sid);
      let variants = local.variants;

      // Filter by search query (name, barcode, size, color)
      if (this.activeFilter) {
        variants = variants.filter(v =>
          (v.name && v.name.toLowerCase().includes(this.activeFilter)) ||
          (v.barcode && v.barcode.toLowerCase().includes(this.activeFilter)) ||
          (v.size && v.size.toLowerCase().includes(this.activeFilter)) ||
          (v.color && v.color.toLowerCase().includes(this.activeFilter))
        );
      }

      if (!variants.length) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#64748b;padding:16px;">No garment variants found. Add your first item above!</td></tr>';
        return;
      }

      tbody.innerHTML = variants.map(v => {
        const price = Number(v.selling_price || v.price || 0).toFixed(2);
        const cost = v.purchase_price ? '₹' + Number(v.purchase_price).toFixed(2) : '-';
        const stock = v.stock_qty !== undefined ? v.stock_qty : (v.stock || 0);
        const stockClass = stock < 5 ? 'style="color:#b91c1c;font-weight:700;"' : '';

        return `<tr>
          <td><strong>${v.name || v.product_name}</strong></td>
          <td>${v.size || '-'}</td>
          <td>${v.color || '-'}</td>
          <td><code>${v.barcode || '-'}</code></td>
          <td class="right">${cost}</td>
          <td class="right">₹${price}</td>
          <td class="right" ${stockClass}>${stock}</td>
          <td style="text-align:center;white-space:nowrap;">
            <button class="secondary" style="padding:4px 8px;font-size:0.78rem;margin-right:4px;" onclick="InventoryModule.editVariant('${v.id}')">Edit</button>
            <button class="danger" style="padding:4px 8px;font-size:0.78rem;" onclick="InventoryModule.deleteItem('${v.id}')">Del</button>
          </td>
        </tr>`;
      }).join('');
    }
  };

  window.InventoryService = InventoryService;
  window.InventoryModule = InventoryService;
})();
