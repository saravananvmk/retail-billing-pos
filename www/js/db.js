(function () {
  const key = (id) => 'retail_pos_shop_' + id;
  window.ShopStore = {
    state: { shop: null, items: [], bills: [] },
    loadLocal(shop) {
      try {
        const d = JSON.parse(localStorage.getItem(key(shop.id)) || '{}');
        this.state = { shop, items: d.items || [], bills: d.bills || [] };
      } catch (_e) {
        this.state = { shop, items: [], bills: [] };
      }
      return this.state;
    },
    persistLocal() {
      if (!this.state.shop) return;
      localStorage.setItem(key(this.state.shop.id), JSON.stringify({
        items: this.state.items,
        bills: this.state.bills
      }));
    },
    setBadge(t) {
      const el = document.getElementById('syncBadge');
      if (el) el.textContent = t;
    },
    async syncFromCloud() {
      const shop = this.state.shop;
      if (!shop) return;
      const sb = window.AuthService.client;
      this.setBadge('Syncing...');
      try {
        const { data: items, error: ie } = await sb
          .from('items')
          .select('*')
          .eq('shop_id', shop.id)
          .order('id', { ascending: true });
        if (ie) throw ie;

        const { data: bills, error: be } = await sb
          .from('bills')
          .select('*')
          .eq('shop_id', shop.id)
          .order('created_at', { ascending: false });
        if (be) throw be;

        this.state.items = (items || []).map(r => ({
          id: Number(r.id),
          name: r.name,
          price: Number(r.price) || 0,
          stock: Number(r.stock) || 0
        }));

        this.state.bills = (bills || []).map(b => ({
          id: b.id,
          date: b.created_at ? new Date(b.created_at).toLocaleString() : new Date().toLocaleString(),
          customer: b.customer || 'Walk-in Customer',
          phone: b.phone || '',
          items: Array.isArray(b.items) ? b.items : [],
          total: Number(b.total) || 0
        }));

        this.persistLocal();
        this.setBadge('Cloud OK');
      } catch (_e) {
        this.setBadge('Offline Mode');
      }
    },
    async upsertItem(item) {
      this.persistLocal();
      const shop = this.state.shop;
      if (!shop) return;
      try {
        const { error } = await window.AuthService.client
          .from('items')
          .upsert([{
            id: item.id,
            shop_id: shop.id,
            name: item.name,
            price: Number(item.price),
            stock: Number(item.stock),
            updated_at: new Date().toISOString()
          }], { onConflict: 'id' });
        if (error) throw error;
        this.setBadge('Cloud OK');
      } catch (_e) {
        this.setBadge('Offline Saved');
      }
    },
    async deleteItem(id) {
      this.persistLocal();
      const shop = this.state.shop;
      if (!shop) return;
      try {
        const { error } = await window.AuthService.client
          .from('items')
          .delete()
          .eq('id', id)
          .eq('shop_id', shop.id);
        if (error) throw error;
        this.setBadge('Cloud OK');
      } catch (_e) {
        this.setBadge('Offline Saved');
      }
    },
    async saveBill(bill) {
      this.persistLocal();
      const shop = this.state.shop;
      if (!shop) return;
      try {
        const { error } = await window.AuthService.client
          .from('bills')
          .upsert([{
            id: bill.id,
            shop_id: shop.id,
            customer: bill.customer,
            phone: bill.phone,
            items: bill.items,
            total: Number(bill.total)
          }], { onConflict: 'id' });
        if (error) throw error;
        this.setBadge('Cloud OK');
      } catch (_e) {
        this.setBadge('Offline Saved');
      }
    },
    async updateShopInfo(name, phone, gstin) {
      const shop = this.state.shop;
      if (!shop) return;
      shop.name = name.trim() || shop.name;
      shop.phone = phone.trim() || null;
      shop.gstin = gstin.trim() || null;
      this.persistLocal();
      try {
        const { error } = await window.AuthService.client
          .from('shops')
          .update({ name: shop.name, phone: shop.phone, gstin: shop.gstin })
          .eq('id', shop.id);
        if (error) throw error;
        this.setBadge('Cloud OK');
      } catch (_e) {
        this.setBadge('Offline Saved');
      }
    }
  };
})();
