(function () {
  const ACTIVE_SHOP_STORAGE_KEY = 'retail_pos_active_shop_id';

  const ShopService = {
    /**
     * Get active shop ID from localStorage
     * @returns {string|null}
     */
    getActiveShopId() {
      return localStorage.getItem(ACTIVE_SHOP_STORAGE_KEY);
    },

    /**
     * Store active shop ID in localStorage
     * @param {string|number} shopId
     */
    setActiveShopId(shopId) {
      if (shopId !== undefined && shopId !== null && shopId !== '') {
        localStorage.setItem(ACTIVE_SHOP_STORAGE_KEY, String(shopId));
      } else {
        this.clearActiveShopId();
      }
    },

    /**
     * Clear active shop ID from localStorage
     */
    clearActiveShopId() {
      localStorage.removeItem(ACTIVE_SHOP_STORAGE_KEY);
    },

    /**
     * Fetch all shops belonging to the logged-in user
     * @returns {Promise<Array>}
     */
    async getUserShops() {
      const sb = window.AuthService?.client;
      if (!sb) throw new Error('Supabase client not initialized');

      let user = window.AuthService?.session?.user;
      if (!user) {
        const { data: { session } } = await sb.auth.getSession();
        user = session?.user;
      }
      if (!user) return [];

      // 1. Fetch user membership records
      const { data: members, error: mErr } = await sb
        .from('shop_members')
        .select('shop_id, role')
        .eq('user_id', user.id);

      if (mErr) {
        console.error('Error fetching shop members:', mErr.message);
        throw mErr;
      }

      if (!members || members.length === 0) {
        return [];
      }

      const shopIds = members.map(m => m.shop_id);

      // 2. Fetch shop details for user shops
      const { data: shops, error: sErr } = await sb
        .from('shops')
        .select('*')
        .in('id', shopIds);

      if (sErr) {
        console.error('Error fetching shops:', sErr.message);
        throw sErr;
      }

      const roleMap = {};
      members.forEach(m => { roleMap[m.shop_id] = m.role; });

      return (shops || []).map(shop => ({
        ...shop,
        role: roleMap[shop.id] || 'member'
      }));
    },

    /**
     * Create a new shop and set logged-in user as owner
     * Accepts either positional params (shop_name, address, gstin, phone) or an object
     * @param {string|Object} shop_name
     * @param {string} [address]
     * @param {string} [gstin]
     * @param {string} [phone]
     * @returns {Promise<Object>}
     */
    async createShop(shop_name, address, gstin, phone) {
      let name, addr, gst, ph;

      if (typeof shop_name === 'object' && shop_name !== null) {
        name = shop_name.shop_name || shop_name.name;
        addr = shop_name.address;
        gst = shop_name.gstin;
        ph = shop_name.phone;
      } else {
        name = shop_name;
        addr = address;
        gst = gstin;
        ph = phone;
      }

      name = String(name || '').trim();
      if (!name) {
        throw new Error('Shop name is required');
      }

      const sb = window.AuthService?.client;
      if (!sb) throw new Error('Supabase client not initialized');

      let user = window.AuthService?.session?.user;
      if (!user) {
        const { data: { session } } = await sb.auth.getSession();
        user = session?.user;
      }
      if (!user) throw new Error('User must be logged in to create a shop');

      const payload = {
        name: name,
        phone: ph ? String(ph).trim() : null,
        gstin: gst ? String(gst).trim() : null
      };

      if (addr) {
        payload.address = String(addr).trim();
      }

      // Insert shop record
      const { data: shopRow, error: shopErr } = await sb
        .from('shops')
        .insert([payload])
        .select()
        .single();

      if (shopErr) {
        console.error('createShop error:', shopErr.message);
        throw shopErr;
      }

      // Associate user as owner
      const { error: memErr } = await sb
        .from('shop_members')
        .insert([{
          shop_id: shopRow.id,
          user_id: user.id,
          role: 'owner'
        }]);

      if (memErr) {
        console.error('Error creating owner membership:', memErr.message);
        throw memErr;
      }

      // Save as active shop
      this.setActiveShopId(shopRow.id);

      return shopRow;
    },

    /**
     * Get the active shop object for the logged in user
     * @returns {Promise<Object|null>}
     */
    async getActiveShop() {
      const activeId = this.getActiveShopId();
      const shops = await this.getUserShops();
      if (!shops || shops.length === 0) return null;
      if (activeId) {
        const found = shops.find(s => String(s.id) === String(activeId));
        if (found) return found;
      }
      // Default to first shop and persist active ID
      this.setActiveShopId(shops[0].id);
      return shops[0];
    }
  };

  window.ShopService = ShopService;
  window.ShopModule = ShopService;
})();
