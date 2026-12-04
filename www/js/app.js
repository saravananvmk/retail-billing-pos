(function () {
  window.AppController = {
    switchTab(tab) {
      ['billing', 'inventory', 'history'].forEach(t => {
        document.getElementById('tab-' + t).classList.toggle('hidden', t !== tab);
        document.getElementById('nav-' + t).classList.toggle('active', t === tab);
      });
      this.renderAll();
    },
    renderAll() {
      const shop = window.ShopStore.state.shop;
      document.getElementById('shopTitle').textContent = (shop && shop.name) || 'Retail POS';
      window.BillingModule.render();
      window.InventoryModule.render();
      window.HistoryModule.render();
    },
    async onShopReady(shop) {
      window.ShopStore.loadLocal(shop);
      this.renderAll();
      await window.ShopStore.syncFromCloud();
      this.renderAll();
    }
  };
  document.addEventListener('DOMContentLoaded', () => {
    window.AuthService.init((s) => window.AppController.onShopReady(s));
  });
})();
