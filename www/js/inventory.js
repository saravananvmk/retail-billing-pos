(function () {
  window.InventoryModule = {
    async saveItem() {
      const name = document.getElementById('itemName').value.trim();
      const price = parseFloat(document.getElementById('itemPrice').value);
      const stock = parseInt(document.getElementById('itemStock').value, 10);
      if (!name || isNaN(price) || isNaN(stock)) return alert('Enter valid item, price, and stock');
      const items = window.ShopStore.state.items;
      const ex = items.find(i => i.name.toLowerCase() === name.toLowerCase());
      let target;
      if (ex) {
        ex.price = price;
        ex.stock = stock;
        target = ex;
      } else {
        target = { id: Date.now(), name, price, stock };
        items.push(target);
      }
      document.getElementById('itemName').value = '';
      document.getElementById('itemPrice').value = '';
      document.getElementById('itemStock').value = '';
      await window.ShopStore.upsertItem(target);
      window.AppController.renderAll();
    },
    async deleteItem(id) {
      window.ShopStore.state.items = window.ShopStore.state.items.filter(i => i.id !== id);
      await window.ShopStore.deleteItem(id);
      window.AppController.renderAll();
    },
    render() {
      const items = window.ShopStore.state.items;
      document.getElementById('inventoryBody').innerHTML = items.length
        ? items.map(i => `<tr><td>${i.name}</td><td class="right">₹${i.price.toFixed(2)}</td><td class="right">${i.stock}</td><td><button class="danger" onclick="InventoryModule.deleteItem(${i.id})">Del</button></td></tr>`).join('')
        : '<tr><td colspan="4" style="color:#64748b;">No items yet.</td></tr>';
    }
  };
})();
