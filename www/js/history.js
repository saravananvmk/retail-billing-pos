(function () {
  window.HistoryModule = {
    async saveSettings() {
      await window.ShopStore.updateShopInfo(
        document.getElementById('shopNameInput').value,
        document.getElementById('shopPhoneInput').value,
        document.getElementById('shopGstinInput').value
      );
      window.AppController.renderAll();
      alert('Shop details saved');
    },
    render() {
      const { shop, bills } = window.ShopStore.state;
      if (shop) {
        document.getElementById('shopNameInput').value = shop.name || '';
        document.getElementById('shopPhoneInput').value = shop.phone || '';
        document.getElementById('shopGstinInput').value = shop.gstin || '';
      }
      const sales = bills.reduce((s, b) => s + Number(b.total || 0), 0);
      document.getElementById('totalBillsCount').textContent = bills.length;
      document.getElementById('totalSalesAmount').textContent = '₹' + sales.toFixed(2);
      document.getElementById('billsList').innerHTML = bills.length
        ? bills.map(b => `<div class="bill-item"><div><strong>${b.id}</strong> — ${b.customer}${b.phone ? ' (' + b.phone + ')' : ''}</div><div style="font-size:0.8rem;color:#64748b;">${b.date}</div><div style="margin-top:4px;">${(b.items || []).map(x => `${x.name} x${x.qty}`).join(', ')}</div><div style="margin-top:4px;font-weight:700;">Total: ₹${Number(b.total || 0).toFixed(2)}</div></div>`).join('')
        : '<p style="color:#64748b;">No bills saved yet.</p>';
    }
  };
})();
