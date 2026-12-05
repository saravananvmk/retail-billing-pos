import { supabase } from './auth.js';
import { getActiveShopId } from './shop.js';

export function calculateCartTotals(items = [], discountAmount = 0, gstRate = 5) {
  const subtotal = items.reduce((sum, item) => {
    const qty = Number(item.qty || 0);
    const price = Number(item.selling_price || 0);
    return sum + qty * price;
  }, 0);

  const safeDiscount = Math.min(Math.max(Number(discountAmount || 0), 0), subtotal);
  const taxableAmount = Math.max(subtotal - safeDiscount, 0);
  const gstAmount = Number(((taxableAmount * Number(gstRate || 0)) / 100).toFixed(2));
  const grandTotal = Number((taxableAmount + gstAmount).toFixed(2));

  return {
    subtotal: Number(subtotal.toFixed(2)),
    discountAmount: Number(safeDiscount.toFixed(2)),
    taxableAmount: Number(taxableAmount.toFixed(2)),
    gstRate: Number(gstRate || 0),
    gstAmount,
    grandTotal
  };
}

export function addOrUpdateCartItem(cart = [], variant, qty = 1) {
  const addQty = Number(qty || 1);
  if (!variant || !variant.id || addQty <= 0) return cart;

  const idx = cart.findIndex((c) => c.variant_id === variant.id);
  if (idx >= 0) {
    const updated = [...cart];
    updated[idx] = { ...updated[idx], qty: Number(updated[idx].qty || 0) + addQty };
    return updated;
  }

  return [
    ...cart,
    {
      variant_id: variant.id,
      product_id: variant.product_id,
      name: variant.product_name || variant.name || 'Garment Item',
      size: variant.size || '',
      color: variant.color || '',
      barcode: variant.barcode || variant.sku || '',
      selling_price: Number(variant.selling_price || 0),
      qty: addQty
    }
  ];
}

export function setCartItemQty(cart = [], variantId, qty) {
  const nextQty = Number(qty);
  if (nextQty <= 0) {
    return cart.filter((c) => c.variant_id !== variantId);
  }
  return cart.map((c) => (c.variant_id === variantId ? { ...c, qty: nextQty } : c));
}

export function removeCartItem(cart = [], variantId) {
  return cart.filter((c) => c.variant_id !== variantId);
}

export async function createInvoice({ items = [], discountAmount = 0, gstRate = 5, paymentMode = 'CASH', customerPhone = '' }) {
  const shopId = getActiveShopId ? getActiveShopId() : localStorage.getItem('active_shop_id');
  if (!shopId) throw new Error('Active shop_id select pannunga.');
  if (!items.length) throw new Error('Cart empty-aa irukku.');

  const totals = calculateCartTotals(items, discountAmount, gstRate);

  const { data: invoice, error: invError } = await supabase
    .from('invoices')
    .insert({
      shop_id: shopId,
      customer_phone: customerPhone || null,
      payment_mode: paymentMode,
      subtotal: totals.subtotal,
      discount_amount: totals.discountAmount,
      gst_rate: totals.gstRate,
      gst_amount: totals.gstAmount,
      grand_total: totals.grandTotal
    })
    .select()
    .single();

  if (invError) throw invError;

  const invoiceItemsPayload = items.map((item) => ({
    invoice_id: invoice.id,
    shop_id: shopId,
    variant_id: item.variant_id,
    qty: Number(item.qty),
    unit_price: Number(item.selling_price),
    line_total: Number((Number(item.qty) * Number(item.selling_price)).toFixed(2))
  }));

  const { error: itemsError } = await supabase.from('invoice_items').insert(invoiceItemsPayload);
  if (itemsError) throw itemsError;

  for (const item of items) {
    const soldQty = Number(item.qty || 0);
    const { data: variantRow, error: fetchVarErr } = await supabase
      .from('product_variants')
      .select('id, stock_qty')
      .eq('id', item.variant_id)
      .eq('shop_id', shopId)
      .single();

    if (fetchVarErr) throw fetchVarErr;

    const nextStock = Math.max(Number(variantRow.stock_qty || 0) - soldQty, 0);
    const { error: updErr } = await supabase
      .from('product_variants')
      .update({ stock_qty: nextStock })
      .eq('id', item.variant_id)
      .eq('shop_id', shopId);

    if (updErr) throw updErr;
  }

  return { invoice, totals };
}
