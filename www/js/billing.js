(function () {
  let cart = [];
  window.BillingModule = {
    addToCart() {
      const items = window.ShopStore.state.items;
      const itemId = parseInt(document.getElementById('billItemSelect').value, 10);
      const qty = parseInt(document.getElementById('billQty').value, 10);
      const item = items.find(i => i.id === itemId);
      if (!item || isNaN(qty) || qty < 1) return;
      if (qty > item.stock) return alert('Insufficient stock');
      const found = cart.find(c => c.id === item.id);
      if (found) {
        if (found.qty + qty > item.stock) return alert('Exceeds stock');
        found.qty += qty;
      } else {
        cart.push({ id: item.id, name: item.name, price: item.price, qty });
      }
      this.renderCart();
    },
    removeItem(id) {
      cart = cart.filter(c => c.id !== id);
      this.renderCart();
    },
    renderCart() {
      let total = 0;
      document.getElementById('cartBody').innerHTML = cart.map(c => {
        const line = c.price * c.qty;
        total += line;
        return `<tr><td>${c.name}</td><td class="right">${c.qty}</td><td class="right">₹${c.price.toFixed(2)}</td><td class="right">₹${line.toFixed(2)}</td><td><button class="danger" onclick="BillingModule.removeItem(${c.id})">X</button></td></tr>`;
      }).join('');
      document.getElementById('cartTotal').textContent = '₹' + total.toFixed(2);
    },
    async saveBill() {
      if (!cart.length) return alert('Cart is empty');
      const state = window.ShopStore.state;
      const customer = document.getElementById('customerName').value.trim() || 'Walk-in Customer';
      const phone = document.getElementById('customerPhone').value.trim();
      let total = 0;
      const touched = [];
      cart.forEach(c => {
        total += c.price * c.qty;
        const it = state.items.find(i => i.id === c.id);
        if (it) {
          it.stock = Math.max(0, it.stock - c.qty);
          touched.push(it);
        }
      });
      const bill = {
        id: 'INV-' + Date.now().toString().slice(-6),
        date: new Date().toLocaleString(),
        customer,
        phone,
        items: [...cart],
        total
      };
      state.bills.unshift(bill);
      cart = [];
      document.getElementById('customerName').value = '';
      document.getElementById('customerPhone').value = '';
      await window.ShopStore.saveBill(bill);
      for (const it of touched) await window.ShopStore.upsertItem(it);
      window.AppController.renderAll();
      alert('Bill saved: ' + bill.id);
    },
    render() {
      const items = window.ShopStore.state.items;
      document.getElementById('billItemSelect').innerHTML = items.length
        ? items.map(i => `<option value="${i.id}">${i.name} (₹${i.price} | Stock: ${i.stock})</option>`).join('')
        : '<option value="">Add items in Inventory first</option>';
      this.renderCart();
    }
  };
})();
