import React, { useState, useEffect } from 'react';
import { Scan, Search, User, MoreVertical, Minus, Plus, Banknote, CreditCard, Landmark, Receipt, ShoppingBag, Loader2, Trash2, X, Calendar, Monitor, Tag, Percent, Bookmark, Clock, Share2, Edit3, DollarSign, RotateCcw, Check, PackagePlus, Coins } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Scanner } from '@yudiel/react-qr-scanner';
import { AdminOverrideModal } from '../components/AdminOverrideModal';
import { ProductModal } from '../components/ProductModal';
import html2canvas from 'html2canvas';
import { RAIMEN_LOGO_BASE64 } from '../lib/logoBase64';

interface Product {
  id: string;
  name: string;
  sku: string;
  price: number;
  image: string;
  stock: number;
  category: string;
}

interface Customer {
  id: string;
  name: string;
  rfc?: string;
  email?: string;
  phone?: string;
}

interface CartItem extends Product {
  cartItemId: string;
  productId: string | null;
  isCustom?: boolean;
  qty: number;
  originalPrice?: number;
}

const DRAFT_CART_KEY = 'raimen_pos_draft_cart_v1';
const CUSTOM_SALE_ITEMS_KEY = 'raimen_custom_sale_items_v1';
const makeCartItemId = () => `line-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export function POSView() {
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(DRAFT_CART_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      return parsed.map((item: any) => ({
        ...item,
        cartItemId: item.cartItemId || makeCartItemId(),
        productId: item.isCustom ? null : (item.productId ?? item.id)
      }));
    } catch {
      return [];
    }
  });
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [activeCategory, setActiveCategory] = useState<string>('Todos');
  const [searchSku, setSearchSku] = useState('');
  
  const [loading, setLoading] = useState(true);
  const [processingSale, setProcessingSale] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('Efectivo');
  const [completedSale, setCompletedSale] = useState<any>(null);
  const [customDate, setCustomDate] = useState('');

  // Layaway states
  const [showLayawayModal, setShowLayawayModal] = useState(false);
  const [layawayCustomerName, setLayawayCustomerName] = useState('');
  const [layawayCustomerPhone, setLayawayCustomerPhone] = useState('');
  const [layawayDeposit, setLayawayDeposit] = useState('');
  const [layawayDate, setLayawayDate] = useState('');
  const [processingLayaway, setProcessingLayaway] = useState(false);
  const [completedLayaway, setCompletedLayaway] = useState<any>(null);
  const [printingRawBT, setPrintingRawBT] = useState(false);

  const [promoDiscountEnabled, setPromoDiscountEnabled] = useState(false);
  const [manualDiscountEnabled, setManualDiscountEnabled] = useState(false);
  const [manualDiscountType, setManualDiscountType] = useState<'percent' | 'fixed'>('percent');
  const [manualDiscountValue, setManualDiscountValue] = useState<number>(10);
  const [showDiscountModal, setShowDiscountModal] = useState(false);
  const [showMobileCartModal, setShowMobileCartModal] = useState(false);

  const [adminAction, setAdminAction] = useState<{action: string, payload?: any} | null>(null);

  const [requiresOpening, setRequiresOpening] = useState(false);
  const [initialAmount, setInitialAmount] = useState('');
  const [openingRegister, setOpeningRegister] = useState(false);

  const [todaySalesTotal, setTodaySalesTotal] = useState(0);
  const [todaySalesCount, setTodaySalesCount] = useState(0);

  // Quick product creation modal & custom concept ("Diferencia / Abono") modal
  const [showQuickProductModal, setShowQuickProductModal] = useState(false);
  const [showCustomItemModal, setShowCustomItemModal] = useState(false);
  const [customItemName, setCustomItemName] = useState('Diferencia');
  const [customItemPrice, setCustomItemPrice] = useState('');
  const [customItemQty, setCustomItemQty] = useState('1');

  const sessionUser = JSON.parse(localStorage.getItem('raimen_pos_user') || '{}');

  useEffect(() => {
    try {
      if (cart.length > 0) {
        localStorage.setItem(DRAFT_CART_KEY, JSON.stringify(cart));
      } else {
        localStorage.removeItem(DRAFT_CART_KEY);
      }
    } catch (err) {
      console.warn('Error guardando borrador de ticket:', err);
    }
  }, [cart]);

  const fetchProducts = async () => {
    try {
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .eq('active', true)
        .order('name');
      if (error) throw error;
      setProducts(data || []);
    } catch (err) {
      console.error('Error refrescando productos:', err);
    }
  };

  const fetchTodaySales = async () => {
    try {
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);

      let query = supabase
        .from('sales')
        .select('total')
        .gte('created_at', startOfDay.toISOString());

      if (sessionUser.branch_id) {
        query = query.eq('branch_id', sessionUser.branch_id);
      }

      const { data } = await query;
      if (data) {
        const sum = data.reduce((acc, s) => acc + (Number(s.total) || 0), 0);
        setTodaySalesTotal(sum);
        setTodaySalesCount(data.length);
      }
    } catch (err) {
      console.error('Error fetching today sales:', err);
    }
  };

  useEffect(() => {
    async function fetchData() {
      try {
        const [prodRes, custRes, activeRegRes] = await Promise.all([
          supabase.from('products').select('*').eq('active', true).order('name'),
          supabase.from('customers').select('id, name, rfc, email, phone').order('name'),
          sessionUser.branch_id ? supabase.from('cash_registers').select('id').eq('branch_id', sessionUser.branch_id).eq('status', 'open').maybeSingle() : Promise.resolve({ data: null, error: null })
        ]);
        
        if (prodRes.error) throw prodRes.error;
        if (custRes.error) throw custRes.error;
        
        setProducts(prodRes.data || []);
        setCustomers(custRes.data || []);

        if (sessionUser.branch_id && !activeRegRes.data) {
          setRequiresOpening(true);
        }
        
        // Auto select Publico en general
        const publico = custRes.data?.find(c => c.name.toLowerCase().includes('público en general'));
        if (publico) setSelectedCustomerId(publico.id);
        else if (custRes.data && custRes.data.length > 0) setSelectedCustomerId(custRes.data[0].id);

      } catch (err) {
        console.error('Error fetching data:', err);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
    fetchTodaySales();

    const channel = supabase
      .channel('realtime_sales_pos')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'sales' }, () => {
        fetchTodaySales();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const categories = ['Todos', ...Array.from(new Set(products.map(p => p.category || 'General')))];
  
  const filteredProducts = products.filter(p => {
    const matchCat = activeCategory === 'Todos' || p.category === activeCategory;
    const matchSearch = !searchSku || p.sku.toLowerCase().includes(searchSku.toLowerCase()) || p.name.toLowerCase().includes(searchSku.toLowerCase()) || p.price.toString().includes(searchSku.toLowerCase());
    return matchCat && matchSearch;
  });

  // State for modifying price of an item already in cart
  const [editingPriceItem, setEditingPriceItem] = useState<{
    cartItemId: string;
    id: string;
    productId: string | null;
    isCustom?: boolean;
    name: string;
    sku: string;
    currentPrice: number;
    originalPrice: number;
    qty: number;
    image?: string;
  } | null>(null);
  const [newPriceInput, setNewPriceInput] = useState<string>('');
  const [splitSingleUnit, setSplitSingleUnit] = useState<boolean>(false);

  // State for "ask price when adding" toggle / prompt
  const [askPriceOnAdd, setAskPriceOnAdd] = useState<boolean>(false);
  const [pendingAddProduct, setPendingAddProduct] = useState<Product | null>(null);
  const [pendingPriceInput, setPendingPriceInput] = useState<string>('');

  const updateQty = (cartItemId: string, delta: number) => {
    setCart(prev => prev.map(c => c.cartItemId === cartItemId ? { ...c, qty: Math.max(0, c.qty + delta) } : c).filter(c => c.qty > 0));
  };

  const addToCart = (product: Product, customPrice?: number) => {
    if (product.stock <= 0) return;
    const basePrice = Number(product.price) || 0;
    const finalPrice = typeof customPrice === 'number' && !isNaN(customPrice) ? Math.max(0, customPrice) : basePrice;

    setCart(prev => {
      // Match ONLY if it's the same product AND has the exact same unit price!
      // This allows having the same product multiple times in the same ticket at different prices (e.g. $15 and $20).
      const existing = prev.find(c => !c.isCustom && c.productId === product.id && Math.abs(c.price - finalPrice) < 0.005);
      if (existing) {
        return prev.map(c => c.cartItemId === existing.cartItemId ? { ...c, qty: c.qty + 1 } : c);
      }
      return [
        ...prev,
        {
          ...product,
          cartItemId: makeCartItemId(),
          productId: product.id,
          isCustom: false,
          price: finalPrice,
          originalPrice: basePrice,
          qty: 1
        }
      ];
    });
  };

  const handleOpenCustomItemModal = (defaultConcept: string = 'Diferencia') => {
    setCustomItemName(defaultConcept);
    setCustomItemPrice('');
    setCustomItemQty('1');
    setShowCustomItemModal(true);
  };

  const handleAddCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    const concept = customItemName.trim();
    const parsedPrice = parseFloat(customItemPrice);
    const parsedQty = Math.max(1, parseInt(customItemQty, 10) || 1);

    if (!concept) {
      alert('Por favor ingresa el concepto (ej. Diferencia o Abono).');
      return;
    }
    if (isNaN(parsedPrice) || parsedPrice <= 0) {
      alert('Por favor ingresa un monto válido mayor a $0.');
      return;
    }

    const newCustomLine: CartItem = {
      cartItemId: makeCartItemId(),
      id: `custom-${Date.now()}`,
      productId: null,
      isCustom: true,
      name: concept,
      sku: 'CONCEPTO',
      price: parsedPrice,
      originalPrice: parsedPrice,
      image: '',
      stock: 999999,
      category: 'Concepto',
      qty: parsedQty
    };

    setCart(prev => [...prev, newCustomLine]);
    setShowCustomItemModal(false);
    setCustomItemName('Diferencia');
    setCustomItemPrice('');
    setCustomItemQty('1');
  };

  const updateItemPrice = (cartItemId: string, newPrice: number, splitOne: boolean = false) => {
    const validPrice = Math.max(0, isNaN(newPrice) ? 0 : newPrice);
    setCart(prev => {
      const targetIndex = prev.findIndex(c => c.cartItemId === cartItemId);
      if (targetIndex === -1) return prev;
      const target = prev[targetIndex];

      // Option: Split 1 unit from a multi-qty line into a separate line at the new price
      if (splitOne && target.qty > 1) {
        if (Math.abs(target.price - validPrice) < 0.005) return prev;
        const updated = prev.map((c, idx) => idx === targetIndex ? { ...c, qty: c.qty - 1 } : c);
        const samePriceLineIdx = !target.isCustom
          ? updated.findIndex(c => !c.isCustom && c.productId === target.productId && Math.abs(c.price - validPrice) < 0.005)
          : -1;

        if (samePriceLineIdx !== -1) {
          return updated.map((c, idx) => idx === samePriceLineIdx ? { ...c, qty: c.qty + 1 } : c);
        }

        const splitLine: CartItem = {
          ...target,
          cartItemId: makeCartItemId(),
          price: validPrice,
          qty: 1
        };
        const result = [...updated];
        result.splice(targetIndex + 1, 0, splitLine);
        return result;
      }

      // Standard update: change price of the whole line.
      // If another non-custom line of the same product already has this exact price, merge cleanly.
      const duplicateIdx = !target.isCustom
        ? prev.findIndex(c => c.cartItemId !== cartItemId && !c.isCustom && c.productId === target.productId && Math.abs(c.price - validPrice) < 0.005)
        : -1;

      if (duplicateIdx !== -1) {
        return prev
          .map((c, idx) => idx === duplicateIdx ? { ...c, qty: c.qty + target.qty } : c)
          .filter(c => c.cartItemId !== cartItemId);
      }

      return prev.map(c => c.cartItemId === cartItemId ? { ...c, price: validPrice } : c);
    });
  };

  const handleOpenPriceModal = (item: CartItem) => {
    const orig = item.isCustom
      ? item.price
      : (item.originalPrice ?? (products.find(p => p.id === item.productId)?.price ?? item.price));
    setEditingPriceItem({
      cartItemId: item.cartItemId,
      id: item.id,
      productId: item.productId,
      isCustom: item.isCustom,
      name: item.name,
      sku: item.sku,
      currentPrice: item.price,
      originalPrice: orig,
      qty: item.qty,
      image: item.image
    });
    setNewPriceInput(item.price.toString());
    setSplitSingleUnit(false);
  };

  const handleSavePriceModal = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!editingPriceItem) return;
    const p = parseFloat(newPriceInput);
    if (!isNaN(p) && p >= 0) {
      updateItemPrice(editingPriceItem.cartItemId, p, splitSingleUnit);
    }
    setEditingPriceItem(null);
    setSplitSingleUnit(false);
  };

  const handleProductClick = (product: Product) => {
    if (product.stock <= 0) return;
    if (askPriceOnAdd) {
      setPendingAddProduct(product);
      setPendingPriceInput(product.price.toString());
    } else {
      addToCart(product);
    }
  };

  const handleConfirmPendingAdd = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!pendingAddProduct) return;
    const p = parseFloat(pendingPriceInput);
    const finalPrice = (!isNaN(p) && p >= 0) ? p : pendingAddProduct.price;
    addToCart(pendingAddProduct, finalPrice);
    setPendingAddProduct(null);
  };

  const requestRemoveFromCart = (cartItemId: string) => {
    executeRemoveFromCart(cartItemId);
  };

  const executeRemoveFromCart = (cartItemId: string) => {
    setCart(prev => prev.filter(c => c.cartItemId !== cartItemId));
    setAdminAction(null);
  };

  const handleOpenRegister = async () => {
    if (!initialAmount || isNaN(parseFloat(initialAmount))) return;
    setOpeningRegister(true);
    try {
      const payload = {
        branch_id: sessionUser.branch_id,
        user_id: sessionUser.id,
        opening_amount: parseFloat(initialAmount),
        status: 'open'
      };
      
      const { error } = await supabase.from('cash_registers').insert([payload]);
      if (error) throw error;
      setRequiresOpening(false);
    } catch (err) {
      console.error('Error al abrir la caja:', err);
      alert('Hubo un error al intentar abrir la caja.');
    } finally {
      setOpeningRegister(false);
    }
  };

  const handleScan = (detectedCodes: any[]) => {
    if (detectedCodes && detectedCodes.length > 0) {
      const sku = detectedCodes[0].rawValue;
      const product = products.find(p => p.sku === sku);
      if (product) {
        if (askPriceOnAdd) {
          setPendingAddProduct(product);
          setPendingPriceInput(product.price.toString());
        } else {
          addToCart(product);
        }
      }
    }
  };

  const sumProducts = cart.reduce((acc, item) => acc + (item.price * item.qty), 0);
  const totalItems = cart.reduce((acc, item) => acc + item.qty, 0);
  const regularItemsCount = cart.filter(i => !i.isCustom).reduce((acc, item) => acc + item.qty, 0);
  const regularSum = cart.filter(i => !i.isCustom).reduce((acc, item) => acc + (item.price * item.qty), 0);
  
  // Descuento 5% ahora se activa manualmente mediante casilla (ya no automático)
  const promoRuleHint = regularItemsCount >= 3 && regularSum > 350;
  const promoDiscountAmount = promoDiscountEnabled ? sumProducts * 0.05 : 0;

  // Manual discount calculation
  let manualDiscountAmount = 0;
  if (manualDiscountEnabled) {
    if (manualDiscountType === 'percent') {
      manualDiscountAmount = sumProducts * (manualDiscountValue / 100);
    } else {
      manualDiscountAmount = Math.min(sumProducts, manualDiscountValue);
    }
  }

  const hasDiscount = manualDiscountEnabled
    ? manualDiscountAmount > 0
    : (promoDiscountEnabled && promoDiscountAmount > 0);
  const discountAmount = manualDiscountEnabled ? manualDiscountAmount : promoDiscountAmount;
  const discountLabel = manualDiscountEnabled 
    ? (manualDiscountType === 'percent' ? `Descuento Cliente (${manualDiscountValue}%)` : `Descuento Cliente ($${manualDiscountValue.toFixed(2)})`)
    : `Descuento (5%)`;

  const total = Math.max(0, sumProducts - discountAmount);
  const subtotal = total / 1.16;
  const taxes = total - subtotal;

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    setProcessingSale(true);
    
    try {
      // 1. Create Sale
      const salePayload: any = {
        total: total,
        payment_method: paymentMethod,
        cashier_id: sessionUser.id,
        branch_id: sessionUser.branch_id,
        customer_id: selectedCustomerId || null
      };

      if (customDate) {
        salePayload.created_at = new Date(customDate).toISOString();
      }

      const { data: saleData, error: saleError } = await supabase
        .from('sales')
        .insert(salePayload)
        .select()
        .single();
        
      if (saleError) throw saleError;
      
      // 2. Insert Sale Items (supports custom concepts with product_id: null and multiple prices for same product)
      const saleItemsBase = cart.map(item => ({
        sale_id: saleData.id,
        product_id: item.isCustom ? null : item.productId,
        quantity: item.qty,
        price_at_time: item.price
      }));

      const hasCustomItems = cart.some(item => item.isCustom);
      let insertedItems: any[] | null = null;

      if (hasCustomItems) {
        const saleItemsWithName = cart.map(item => ({
          sale_id: saleData.id,
          product_id: item.isCustom ? null : item.productId,
          quantity: item.qty,
          price_at_time: item.price,
          custom_name: item.isCustom ? item.name : null
        }));

        const { data: insCustom, error: customErr } = await supabase
          .from('sale_items')
          .insert(saleItemsWithName)
          .select('id');

        if (!customErr) {
          insertedItems = insCustom;
        } else {
          // Fallback if custom_name column is not yet added in Supabase
          const { data: insFallback, error: itemsError } = await supabase
            .from('sale_items')
            .insert(saleItemsBase)
            .select('id');
          if (itemsError) throw itemsError;
          insertedItems = insFallback;
        }
      } else {
        const { data: insStd, error: itemsError } = await supabase
          .from('sale_items')
          .insert(saleItemsBase)
          .select('id');
        if (itemsError) throw itemsError;
        insertedItems = insStd;
      }

      // Persist custom concept names locally as fallback for OrdersView history
      if (hasCustomItems && insertedItems && insertedItems.length === cart.length) {
        try {
          const existingMap = JSON.parse(localStorage.getItem(CUSTOM_SALE_ITEMS_KEY) || '{}');
          cart.forEach((item, idx) => {
            if (item.isCustom && insertedItems![idx]?.id) {
              existingMap[insertedItems![idx].id] = item.name;
            }
          });
          localStorage.setItem(CUSTOM_SALE_ITEMS_KEY, JSON.stringify(existingMap));
        } catch (e) {
          console.warn('Error guardando nombres de conceptos locales:', e);
        }
      }
      
      // Prepare ticket data
      setCompletedSale({
        id: saleData.id,
        items: [...cart],
        sumProducts: sumProducts,
        discountAmount: discountAmount,
        hasDiscount: hasDiscount,
        discountLabel: discountLabel,
        isManualDiscount: manualDiscountEnabled,
        total: total,
        subtotal: subtotal,
        taxes: taxes,
        payment_method: paymentMethod,
        date: new Date().toLocaleString('es-MX'),
        customer: customers.find(c => c.id === selectedCustomerId)
      });

      setCart([]);
      localStorage.removeItem(DRAFT_CART_KEY);
      setPromoDiscountEnabled(false);
      setManualDiscountEnabled(false);
      setTodaySalesTotal(prev => prev + total);
      setTodaySalesCount(prev => prev + 1);
      fetchProducts();
      
    } catch (err) {
      console.error('Error procesando venta:', err);
      alert('Error al procesar la venta');
    } finally {
      setProcessingSale(false);
    }
  };

  const handleOpenLayawayModal = () => {
    if (cart.length === 0) return;
    const cust = customers.find(c => c.id === selectedCustomerId);
    if (cust && !cust.name.toLowerCase().includes('público en general')) {
      setLayawayCustomerName(cust.name);
      setLayawayCustomerPhone(cust.phone || '');
    } else {
      setLayawayCustomerName('');
      setLayawayCustomerPhone('');
    }
    setLayawayDeposit('');
    setLayawayDate(customDate || '');
    setShowLayawayModal(true);
  };

  const handleCreateLayaway = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    if (!layawayCustomerName.trim()) {
      alert('Por favor ingresa el nombre del cliente.');
      return;
    }
    const deposit = parseFloat(layawayDeposit);
    if (isNaN(deposit) || deposit <= 0) {
      alert('Por favor ingresa un monto a cuenta válido (mayor a $0).');
      return;
    }
    if (deposit > total) {
      alert(`El monto a cuenta no puede exceder el total de la compra ($${total.toFixed(2)}).`);
      return;
    }

    setProcessingLayaway(true);
    try {
      const creationDate = layawayDate
        ? new Date(layawayDate).toISOString()
        : (customDate ? new Date(customDate).toISOString() : new Date().toISOString());

      // Expiration date: creation date + 1 month
      const expDate = new Date(creationDate);
      expDate.setMonth(expDate.getMonth() + 1);

      const code = `APT-${Math.floor(100000 + Math.random() * 900000)}`;
      const remaining = Math.max(0, total - deposit);
      const isCompleted = remaining === 0;

      // 1. Insert into layaways
      const layawayPayload = {
        code: code,
        customer_name: layawayCustomerName.trim(),
        customer_phone: layawayCustomerPhone.trim() || null,
        customer_id: selectedCustomerId || null,
        total: total,
        paid_amount: deposit,
        remaining_amount: remaining,
        expiration_date: expDate.toISOString(),
        status: isCompleted ? 'completed' : 'pending',
        payment_method: paymentMethod,
        branch_id: sessionUser.branch_id || null,
        cashier_id: sessionUser.id || null,
        created_at: creationDate
      };

      const { data: layawayData, error: layawayError } = await supabase
        .from('layaways')
        .insert([layawayPayload])
        .select()
        .single();

      if (layawayError) throw layawayError;

      // 2. Insert items (custom concepts get product_id: null)
      const itemsPayload = cart.map(item => ({
        layaway_id: layawayData.id,
        product_id: item.isCustom ? null : item.productId,
        quantity: item.qty,
        price: item.price
      }));

      const { error: itemsError } = await supabase
        .from('layaway_items')
        .insert(itemsPayload);

      if (itemsError) throw itemsError;

      // 3. Insert initial payment
      const { error: payError } = await supabase
        .from('layaway_payments')
        .insert([{
          layaway_id: layawayData.id,
          amount: deposit,
          payment_method: paymentMethod,
          cashier_id: sessionUser.id || null,
          created_at: creationDate
        }]);

      if (payError) throw payError;

      // 3b. Register in sales table so it automatically reflects in the active cash register and reports
      try {
        const { data: insertedDepositSale, error: depSaleErr } = await supabase.from('sales').insert([{
          total: deposit,
          payment_method: paymentMethod,
          branch_id: sessionUser.branch_id || null,
          cashier_id: sessionUser.id || null,
          customer_id: selectedCustomerId || null,
          type: 'sale',
          created_at: creationDate
        }]).select().single();

        if (!depSaleErr && insertedDepositSale) {
          await supabase.from('sale_items').insert([{
            sale_id: insertedDepositSale.id,
            product_id: null,
            quantity: 1,
            price_at_time: deposit
          }]);
        }
      } catch (depErr) {
        console.warn('Error al registrar anticipo de apartado en ventas:', depErr);
      }

      // 4. Deduct reserved stock (aggregate per productId and skip custom concepts)
      const stockDeductions: Record<string, number> = {};
      for (const item of cart) {
        if (item.isCustom || !item.productId) continue;
        stockDeductions[item.productId] = (stockDeductions[item.productId] || 0) + item.qty;
      }

      for (const [prodId, qtyToDeduct] of Object.entries(stockDeductions)) {
        const { data: prod } = await supabase
          .from('products')
          .select('stock')
          .eq('id', prodId)
          .single();
        if (prod) {
          await supabase
            .from('products')
            .update({ stock: Math.max(0, (prod.stock || 0) - qtyToDeduct) })
            .eq('id', prodId);
        }
      }

      // 5. Open ticket modal for completed layaway
      setCompletedLayaway({
        id: layawayData.id,
        code: code,
        customer_name: layawayCustomerName.trim(),
        customer_phone: layawayCustomerPhone.trim(),
        items: [...cart],
        total: total,
        deposit: deposit,
        remaining: remaining,
        expiration_date: expDate.toLocaleDateString('es-MX'),
        date: new Date(creationDate).toLocaleString('es-MX'),
        payment_method: paymentMethod
      });

      setShowLayawayModal(false);
      setCart([]);
      localStorage.removeItem(DRAFT_CART_KEY);
      setPromoDiscountEnabled(false);
      setManualDiscountEnabled(false);
      fetchProducts();
    } catch (err) {
      console.error('Error al crear el apartado:', err);
      alert('Hubo un error al procesar el apartado.');
    } finally {
      setProcessingLayaway(false);
    }
  };

  return (
    <main className="flex-1 flex flex-col lg:flex-row lg:h-full overflow-y-auto lg:overflow-hidden bg-surface-container-low p-4 lg:p-6 pb-36 lg:pb-6 gap-6">
      
      {/* Left panel & Grid */}
      <div className="flex flex-col xl:flex-row gap-6 lg:min-h-0 lg:flex-1 lg:overflow-hidden">
        
        {/* Scanner Panel & Today Sales Card */}
        <section className="w-full xl:w-1/3 flex flex-col gap-4 flex-shrink-0">
          {/* Card de Ventas del Día */}
          <div className="bg-surface-container-lowest rounded-xl p-4 shadow-sm border border-outline-variant flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-primary-fixed flex items-center justify-center font-bold text-primary">
                <Receipt size={20} />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-on-surface-variant tracking-wider">Ventas del Día en Caja</p>
                <p className="text-title-lg font-extrabold text-primary text-data-mono">${todaySalesTotal.toFixed(2)}</p>
              </div>
            </div>
            <div className="text-right">
              <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-secondary-container text-on-secondary-container border border-outline-variant">
                {todaySalesCount} {todaySalesCount === 1 ? 'venta' : 'ventas'}
              </span>
            </div>
          </div>

          <div className="bg-surface-container-lowest rounded-xl p-4 shadow-sm border border-outline-variant flex-1 flex flex-col min-h-[300px]">
            <h2 className="text-title-md text-primary mb-4 flex items-center gap-2">
              <Scan size={24} />
              Escanear Producto
            </h2>
            <div className="flex-1 relative bg-surface-dim rounded-lg overflow-hidden border-2 border-dashed border-outline flex items-center justify-center min-h-[200px]">
              <Scanner 
                onScan={handleScan}
                allowMultiple={true}
                scanDelay={2000}
                styles={{ container: { width: '100%', height: '100%', position: 'absolute', inset: 0 } }}
              />
              <div className="absolute top-1/2 left-0 w-full h-0.5 bg-secondary-fixed shadow-[0_0_8px_rgba(111,251,190,0.8)] animate-pulse z-10 pointer-events-none"></div>
            </div>
            <div className="mt-4 relative">
              <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant" />
              <input 
                type="text" 
                value={searchSku}
                onChange={(e) => setSearchSku(e.target.value)}
                placeholder="Buscar por SKU, Nombre o Precio..." 
                className="w-full pl-10 pr-4 py-3 rounded-lg border border-outline-variant bg-surface focus:ring-2 focus:ring-primary outline-none" 
              />
            </div>
          </div>
        </section>

        {/* Product Grid */}
        <section className="w-full xl:w-2/3 flex flex-col lg:h-full">
          <div className="flex flex-col gap-2.5 mb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-title-md text-primary">Más Vendidos</h2>
                <button
                  type="button"
                  onClick={() => setShowQuickProductModal(true)}
                  className="px-3 py-1.5 rounded-full text-[11px] font-bold transition-all flex items-center gap-1.5 bg-primary text-on-primary hover:opacity-90 shadow-sm"
                  title="Registrar un producto nuevo en el inventario sin salir de ventas ni perder el ticket"
                >
                  <PackagePlus size={13} />
                  <span>+ Nuevo Producto</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenCustomItemModal('Diferencia')}
                  className="px-3 py-1.5 rounded-full text-[11px] font-bold transition-all flex items-center gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm"
                  title="Añadir una diferencia, abono sin apartado o concepto libre al ticket"
                >
                  <Coins size={13} />
                  <span>+ Diferencia / Abono</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAskPriceOnAdd(!askPriceOnAdd)}
                  className={`px-2.5 py-1.5 rounded-full text-[11px] font-bold transition-all flex items-center gap-1.5 border shadow-xs ${
                    askPriceOnAdd
                      ? 'bg-amber-500 text-white border-amber-600 ring-2 ring-amber-400/30'
                      : 'bg-surface text-on-surface-variant border-outline-variant hover:border-primary hover:text-primary'
                  }`}
                  title="Activar para ingresar el precio al hacer clic en cualquier producto"
                >
                  <Edit3 size={12} />
                  <span>{askPriceOnAdd ? 'Pedir precio al añadir: ACTIVADO' : 'Editar precio al añadir'}</span>
                </button>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const el = document.getElementById('pos-cart-section');
                      if (el) el.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="lg:hidden px-3 py-1.5 bg-primary text-on-primary rounded-full text-xs font-bold flex items-center gap-1 shadow-md animate-bounce"
                  >
                    <Bookmark size={13} />
                    <span>Ver Carrito ({cart.reduce((a, b) => a + b.qty, 0)})</span>
                  </button>
                )}
              </div>
            </div>
            <div className="flex gap-2 overflow-x-auto custom-scrollbar pb-1">
              {categories.map(cat => (
                <button 
                  key={cat}
                  onClick={() => setActiveCategory(cat)}
                  className={`px-4 py-1.5 rounded-full text-label-caps whitespace-nowrap transition-colors border ${activeCategory === cat ? 'bg-primary text-on-primary border-primary' : 'bg-surface text-on-surface-variant border-outline-variant hover:bg-surface-container-high'}`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto pr-2 pb-4 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4 content-start">
            {loading ? (
              <div className="col-span-full flex justify-center items-center h-32 text-on-surface-variant">
                <Loader2 className="animate-spin mr-2" size={24} /> Cargando productos...
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="col-span-full flex justify-center items-center h-32 text-on-surface-variant">
                No hay productos en esta categoría o búsqueda.
              </div>
            ) : filteredProducts.map((p, i) => (
              <div key={p.id} onClick={() => handleProductClick(p)} className={`bg-white/70 backdrop-blur-md rounded-xl p-3 flex flex-col cursor-pointer hover:shadow-md hover:-translate-y-1 transition-all border border-white/50 ${p.stock <= 0 ? 'opacity-60' : ''}`}>
                <div className="aspect-square bg-surface-variant rounded-lg mb-3 overflow-hidden relative flex items-center justify-center">
                  {p.stock <= 0 && <span className="absolute inset-0 bg-white/50 z-10 flex items-center justify-center text-label-caps text-primary font-bold">SIN STOCK</span>}
                  {p.image ? (
                    <img src={p.image} className="w-full h-full object-cover hover:scale-105 transition-transform duration-300" alt={p.name} />
                  ) : (
                    <ShoppingBag size={36} className="text-primary opacity-50" />
                  )}
                  {p.stock > 0 && p.price && (
                     <div 
                       onClick={(e) => {
                         e.stopPropagation();
                         setPendingAddProduct(p);
                         setPendingPriceInput(p.price.toString());
                       }}
                       title="Haz clic aquí para añadir este producto con precio personalizado"
                       className="absolute top-2 right-2 bg-surface/90 hover:bg-primary hover:text-on-primary rounded-full px-2 py-0.5 text-label-caps text-[10px] text-primary shadow-sm flex items-center gap-1 transition-colors group/badge"
                     >
                       <span>${p.price}</span>
                       <Edit3 size={10} className="opacity-70 group-hover/badge:opacity-100" />
                     </div>
                  )}
                </div>
                <h3 className="text-body-sm font-semibold text-on-surface truncate">{p.name}</h3>
                <p className="text-label-caps text-on-surface-variant mt-1 text-[10px]">SKU: {p.sku}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Right Sidebar: Cart */}
      <section id="pos-cart-section" className="w-full lg:w-96 bg-surface-container-lowest rounded-xl shadow-sm border border-outline-variant flex flex-col lg:h-full min-h-[500px] flex-shrink-0 z-10 scroll-mt-20">
        <div className="p-4 border-b border-outline-variant flex flex-col gap-3 bg-surface/50 rounded-t-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3 flex-1">
              <div className="w-10 h-10 rounded-full bg-primary-fixed flex items-center justify-center text-primary font-bold">
                <User size={20} />
              </div>
              <div className="w-full">
                <select 
                  value={selectedCustomerId} 
                  onChange={(e) => setSelectedCustomerId(e.target.value)}
                  className="w-full bg-transparent text-label-caps text-on-surface-variant font-bold outline-none cursor-pointer"
                >
                  <option value="">Seleccionar Cliente...</option>
                  {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            </div>
            <button className="w-8 h-8 rounded-full hover:bg-surface-variant flex items-center justify-center text-on-surface-variant transition-colors shrink-0">
              <MoreVertical size={20} />
            </button>
          </div>
          
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-secondary-container flex items-center justify-center text-on-secondary-container font-bold shrink-0">
              <Calendar size={18} />
            </div>
            <div className="w-full flex flex-col">
              <label className="text-[10px] text-on-surface-variant font-semibold">Fecha (opcional)</label>
              <input
                type="datetime-local"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                className="w-full bg-transparent text-body-sm text-on-surface-variant font-medium outline-none cursor-pointer"
              />
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => handleOpenCustomItemModal('Diferencia')}
              className="flex-1 py-1.5 px-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              title="Añadir concepto de Diferencia, Abono o Anticipo sin producto"
            >
              <Coins size={14} />
              <span>+ Diferencia / Abono</span>
            </button>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (confirm('¿Vaciar el ticket actual?')) {
                    setCart([]);
                    setPromoDiscountEnabled(false);
                    setManualDiscountEnabled(false);
                  }
                }}
                className="py-1.5 px-2.5 rounded-lg border border-error/30 bg-error/5 hover:bg-error/15 text-error text-xs font-bold flex items-center justify-center gap-1 transition-colors"
                title="Limpiar ticket actual"
              >
                <Trash2 size={13} />
                <span>Vaciar</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
          {cart.length === 0 && (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 text-on-surface-variant/70 gap-2">
              <ShoppingBag size={32} className="opacity-35" />
              <p className="text-body-sm font-medium">Ticket vacío</p>
              <p className="text-[11px] max-w-[220px]">Selecciona productos del catálogo o usa <strong>+ Diferencia / Abono</strong> para agregar un monto libre.</p>
            </div>
          )}
          {cart.map((item) => {
            const origPrice = item.isCustom
              ? item.price
              : (item.originalPrice ?? (products.find(p => p.id === item.productId)?.price ?? item.price));
            const isPriceModified = !item.isCustom && Math.abs(origPrice - item.price) > 0.01;

            return (
              <div key={item.cartItemId} className="flex items-center gap-3 py-2 border-b border-outline-variant border-dashed last:border-0">
                <div className={`w-12 h-12 rounded-md overflow-hidden flex-shrink-0 flex items-center justify-center ${item.isCustom ? 'bg-emerald-500/15 text-emerald-700 border border-emerald-500/30' : 'bg-surface-variant'}`}>
                  {item.isCustom ? (
                    <Coins size={22} />
                  ) : item.image ? (
                    <img src={item.image} className="w-full h-full object-cover" alt={item.name} />
                  ) : (
                    <ShoppingBag size={20} className="text-primary opacity-50" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h4 className="text-body-sm font-semibold text-on-surface truncate">{item.name}</h4>
                    {item.isCustom && (
                      <span className="shrink-0 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700">
                        Concepto
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <button
                      type="button"
                      onClick={() => handleOpenPriceModal(item)}
                      className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-left transition-all ${
                        isPriceModified
                          ? 'bg-amber-500/10 border-amber-500/40 text-amber-700 dark:text-amber-300 font-bold'
                          : 'bg-surface-container hover:bg-primary-fixed/30 border-outline-variant hover:border-primary text-on-surface-variant hover:text-primary font-medium'
                      }`}
                      title="Haz clic para modificar el precio o separar 1 unidad con otro precio"
                    >
                      <span className="text-data-mono text-[11px]">${item.price.toFixed(2)}</span>
                      <Edit3 size={11} className="opacity-70" />
                    </button>
                    <span className="text-outline-variant text-[10px]">x{item.qty}</span>
                    {isPriceModified && (
                      <span className="text-[9px] bg-surface-variant text-on-surface-variant px-1 rounded font-medium line-through" title="Precio original de catálogo">
                        ${origPrice.toFixed(2)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 flex-shrink-0">
                  <div className="flex items-center gap-2">
                    <span className="text-data-mono font-bold text-primary">${(item.price * item.qty).toFixed(2)}</span>
                    <button onClick={() => requestRemoveFromCart(item.cartItemId)} className="text-error hover:bg-error-container p-1 rounded-md transition-colors" title="Eliminar"><Trash2 size={16} /></button>
                  </div>
                  <div className="flex items-center bg-surface-container rounded-full overflow-hidden border border-outline-variant">
                    <button onClick={() => updateQty(item.cartItemId, -1)} className="w-6 h-6 flex items-center justify-center hover:bg-surface-variant text-on-surface"><Minus size={14} /></button>
                    <span className="w-6 text-center text-body-sm text-[12px]">{item.qty}</span>
                    <button onClick={() => updateQty(item.cartItemId, 1)} className="w-6 h-6 flex items-center justify-center hover:bg-surface-variant text-on-surface"><Plus size={14} /></button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="p-4 bg-surface rounded-b-xl border-t border-outline-variant">
          {/* Control de Descuento Independiente (Casilla 5% + Personalizado) */}
          <div className="mb-3 flex flex-col gap-2">
            <div className={`w-full py-2 px-3 rounded-lg border transition-all flex items-center justify-between gap-2 ${
              promoDiscountEnabled && !manualDiscountEnabled
                ? 'bg-primary/10 border-primary/40 text-primary'
                : 'bg-surface-container-high border-outline-variant text-on-surface'
            }`}>
              <label className="flex items-center gap-2.5 cursor-pointer select-none flex-1 min-w-0">
                <input
                  type="checkbox"
                  checked={promoDiscountEnabled && !manualDiscountEnabled}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setPromoDiscountEnabled(checked);
                    if (checked) setManualDiscountEnabled(false);
                  }}
                  className="w-4 h-4 accent-primary rounded cursor-pointer shrink-0"
                />
                <div className="min-w-0">
                  <span className="text-body-sm font-semibold block leading-tight">
                    Activar descuento (5%)
                  </span>
                  {promoRuleHint && !promoDiscountEnabled && !manualDiscountEnabled && (
                    <span className="text-[10px] font-bold text-primary/80 block">
                      Sugerido: lleva 3+ pzas y &gt; $350
                    </span>
                  )}
                </div>
              </label>
              <button
                type="button"
                onClick={() => setShowDiscountModal(true)}
                className={`shrink-0 text-xs px-2.5 py-1 rounded-md border font-bold flex items-center gap-1 transition-colors ${
                  manualDiscountEnabled
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface border-outline-variant text-on-surface-variant hover:border-primary hover:text-primary'
                }`}
                title="Configurar un descuento personalizado (% o monto fijo)"
              >
                <Tag size={13} />
                <span>
                  {manualDiscountEnabled
                    ? (manualDiscountType === 'percent' ? `${manualDiscountValue}%` : `$${manualDiscountValue}`)
                    : 'Otro % / $'}
                </span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2 mb-4">
            {hasDiscount && (
              <div className="bg-primary/10 text-primary p-2 rounded-md text-center text-sm font-bold mb-2 border border-primary/20">
                ¡{manualDiscountEnabled ? `Descuento Especial Aplicado (${manualDiscountType === 'percent' ? `${manualDiscountValue}%` : `$${manualDiscountValue.toFixed(2)}`})` : 'Descuento del 5% Activado'}!
              </div>
            )}
            <div className="flex justify-between text-body-sm text-on-surface-variant">
              <span>Suma de productos</span>
              <span className="text-data-mono">${sumProducts.toFixed(2)}</span>
            </div>
            {hasDiscount && (
               <div className="flex justify-between text-body-sm text-primary font-bold">
                 <span>{discountLabel}</span>
                 <span className="text-data-mono">-${discountAmount.toFixed(2)}</span>
               </div>
            )}
            <div className="flex justify-between text-body-sm text-on-surface-variant">
              <span>Subtotal (sin IVA)</span>
              <span className="text-data-mono">${subtotal.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-body-sm text-on-surface-variant">
              <span>Impuestos (IVA 16%)</span>
              <span className="text-data-mono">${taxes.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-title-md mt-2 pt-2 border-t border-outline-variant">
              <span>Total</span>
              <span className="text-data-mono font-bold text-primary">${total.toFixed(2)}</span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 mb-4">
            <button onClick={() => setPaymentMethod('Efectivo')} className={`flex flex-col items-center justify-center py-3 rounded-lg border transition-all h-16 ${paymentMethod === 'Efectivo' ? 'border-primary bg-primary-fixed text-primary ring-2 ring-primary ring-opacity-20' : 'border-outline-variant bg-surface-container-lowest hover:bg-primary-fixed hover:border-primary hover:text-primary text-on-surface-variant'}`}>
              <Banknote size={20} className="mb-1" />
              <span className="text-label-caps text-[10px]">Efectivo</span>
            </button>
            <button onClick={() => setPaymentMethod('Tarjeta')} className={`flex flex-col items-center justify-center py-3 rounded-lg border transition-all h-16 ${paymentMethod === 'Tarjeta' ? 'border-primary bg-primary-fixed text-primary ring-2 ring-primary ring-opacity-20' : 'border-outline-variant bg-surface-container-lowest hover:bg-primary-fixed hover:border-primary hover:text-primary text-on-surface-variant'}`}>
              <CreditCard size={20} className="mb-1" />
              <span className="text-label-caps text-[10px]">Tarjeta</span>
            </button>
            <button onClick={() => setPaymentMethod('Transfer')} className={`flex flex-col items-center justify-center py-3 rounded-lg border transition-all h-16 ${paymentMethod === 'Transfer' ? 'border-primary bg-primary-fixed text-primary ring-2 ring-primary ring-opacity-20' : 'border-outline-variant bg-surface-container-lowest hover:bg-primary-fixed hover:border-primary hover:text-primary text-on-surface-variant'}`}>
              <Landmark size={20} className="mb-1" />
              <span className="text-label-caps text-[10px]">Transferencia</span>
            </button>
          </div>

          <div className="flex gap-2">
            <button disabled={processingSale || processingLayaway || cart.length === 0} onClick={handleCheckout} className="flex-1 bg-secondary text-on-secondary hover:bg-on-secondary-fixed-variant transition-colors rounded-xl py-4 text-body-lg font-bold flex items-center justify-center gap-1.5 shadow-lg h-14 disabled:opacity-50 disabled:cursor-not-allowed">
              {processingSale ? <Loader2 className="animate-spin" size={18} /> : <Receipt size={18} />}
              {processingSale ? 'Procesando...' : 'Cobrar'}
            </button>
            <button disabled={processingSale || processingLayaway || cart.length === 0} onClick={handleOpenLayawayModal} className="flex-1 bg-primary text-on-primary hover:bg-primary/90 transition-colors rounded-xl py-4 text-body-lg font-bold flex items-center justify-center gap-1.5 shadow-lg h-14 disabled:opacity-50 disabled:cursor-not-allowed">
              <Bookmark size={18} />
              Apartar
            </button>
          </div>
        </div>
      </section>

      {/* Ticket Modal */}
      {completedSale && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[200] flex items-center justify-center p-4">
          <div className="bg-surface-container-lowest w-full max-w-sm rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-4 bg-primary text-on-primary flex justify-between items-center shrink-0">
              <h3 className="font-bold flex items-center gap-2"><Receipt size={20}/> Ticket de Venta</h3>
              <button onClick={() => setCompletedSale(null)} className="hover:bg-primary-fixed hover:text-on-primary-fixed rounded-full p-1"><X size={20}/></button>
            </div>
            <div className="p-6 overflow-y-auto flex-1 font-mono text-sm bg-white text-black notranslate" translate="no" id="printable-ticket">
              <div className="text-center mb-4 pb-4 border-b border-black/20 flex flex-col items-center">
                <img 
                  src={RAIMEN_LOGO_BASE64} 
                  alt="RAIMEN" 
                  className="w-14 h-14 object-contain mx-auto mb-2" 
                  style={{ maxWidth: '60px', maxHeight: '60px', width: '60px', height: '60px', objectFit: 'contain', margin: '0 auto 8px auto', display: 'block' }}
                />
                <h2 className="text-xl font-bold notranslate" translate="no">RAIMEN STORE</h2>
                <p className="notranslate" translate="no">Sucursal Principal</p>
                <p>Fecha: {completedSale.date}</p>
                <p>Ticket: {completedSale.id.substring(0,8).toUpperCase()}</p>
              </div>
              <div className="mb-4 pb-4 border-b border-black/20">
                <p><span className="font-bold">Cliente:</span> {completedSale.customer?.name || 'Público en General'}</p>
                {completedSale.customer?.rfc && completedSale.customer.rfc !== 'XAXX010101000' && (
                  <p>RFC: {completedSale.customer.rfc}</p>
                )}
                {completedSale.customer?.email && (
                  <p>Email: {completedSale.customer.email}</p>
                )}
                {completedSale.customer?.phone && (
                  <p>Tel: {completedSale.customer.phone}</p>
                )}
              </div>
              
              {completedSale.hasDiscount && (
                <div className="text-center mb-4 py-2 border-y-2 border-dashed border-black">
                  <p className="font-bold text-lg">🎉 ¡Descuento Aplicado! 🎉</p>
                  <p className="text-sm font-bold mt-1">{completedSale.discountLabel || 'Obtuviste un 5% de descuento'}</p>
                </div>
              )}

              <div className="border-t border-b border-black/20 py-2 mb-4">
                <table className="w-full notranslate" translate="no">
                  <thead>
                    <tr className="text-left"><th className="pb-2">Cant</th><th className="pb-2">Descripción</th><th className="text-right pb-2">Importe</th></tr>
                  </thead>
                  <tbody>
                    {completedSale.items.map((item: any, idx: number) => (
                      <tr key={item.cartItemId || `${item.id}-${idx}`}>
                        <td className="align-top py-1 pr-2">{item.qty}</td>
                        <td className="align-top py-1">
                          {item.name}
                          {item.qty > 1 && <span className="text-[10px] text-black/60 block">(${item.price.toFixed(2)} c/u)</span>}
                        </td>
                        <td className="align-top text-right py-1">${(item.price * item.qty).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              
              {completedSale.hasDiscount && (
                <div className="flex justify-between text-sm mt-2">
                  <span>Subtotal:</span>
                  <span>${completedSale.sumProducts.toFixed(2)}</span>
                </div>
              )}
              {completedSale.hasDiscount && (
                <div className="flex justify-between text-sm">
                  <span>{completedSale.discountLabel || 'Descuento (5%)'}:</span>
                  <span>-${completedSale.discountAmount.toFixed(2)}</span>
                </div>
              )}

              <div className="flex justify-between font-bold text-lg mt-2 pt-2 border-t border-black/20"><span>TOTAL:</span><span>${completedSale.total.toFixed(2)}</span></div>
              <div className="text-center mt-6 text-xs text-black/60 notranslate" translate="no">
                <p>PAGO EN: {completedSale.payment_method.toUpperCase()}</p>
                <p className="mt-3 font-semibold text-[11px] leading-tight text-black/80">Para cualquier cambio o aclaración es indispensable presentar este ticket.</p>
                <p className="mt-2">¡Gracias por su compra!</p>
              </div>
            </div>
            <div className="p-4 bg-surface-container-low border-t border-outline-variant flex flex-col gap-3 shrink-0">
              <div className="flex gap-3">
                <button onClick={() => setCompletedSale(null)} className="flex-1 py-2 rounded-lg border border-outline-variant text-on-surface hover:bg-surface-variant transition-colors font-medium">Nueva Venta</button>
                <button onClick={() => {
                  const printContent = document.getElementById('printable-ticket');
                  const win = window.open('', '', 'width=320,height=600');
                  if(win && printContent) {
                    win.document.write('<html lang="es" class="notranslate" translate="no"><head><title>Imprimir Ticket</title><meta name="google" content="notranslate"><style>@page { size: auto; margin: 0; } body { font-family: monospace; font-size: 12px; margin: 0; padding: 10px; max-width: 300px; margin: 0 auto; color: #000; background: #fff; } img { max-width: 60px !important; max-height: 60px !important; width: 60px !important; height: 60px !important; object-fit: contain !important; margin: 0 auto 8px auto !important; display: block !important; } table { width: 100%; border-collapse: collapse; } th { text-align: left; border-bottom: 1px dashed #000; } td { padding-top: 4px; } .text-right { text-align: right; } .text-center { text-align: center; } .font-bold { font-weight: bold; } .font-semibold { font-weight: 600; } .text-xl { font-size: 16px; } .text-lg { font-size: 14px; } .border-t { border-top: 1px dashed #000; } .border-b { border-bottom: 1px dashed #000; } .border-y-2 { border-top: 2px dashed #000; border-bottom: 2px dashed #000; } .dashed { border-style: dashed; } .my-4 { margin: 10px 0; } .py-2 { padding: 5px 0; } .mt-1 { margin-top: 4px; } .mt-2 { margin-top: 8px; } .mt-3 { margin-top: 12px; }</style></head><body class="notranslate" translate="no">');
                    win.document.write(printContent.innerHTML);
                    win.document.write('</body></html>');
                    win.document.close();
                    win.focus();
                    setTimeout(() => { win.print(); win.close(); }, 250);
                  }
                }} className="flex-1 py-2 rounded-lg bg-primary text-on-primary hover:bg-primary/90 transition-colors font-medium flex justify-center items-center gap-2">
                  <Receipt size={18} /> Imprimir (Web)
                </button>
              </div>
              <button 
                disabled={printingRawBT}
                onClick={async () => {
                  const printElement = document.getElementById('printable-ticket');
                  if (!printElement || !completedSale) return;
                  setPrintingRawBT(true);

                  const sendTextFallback = () => {
                    let text = "RAIMEN STORE\n";
                    text += "Sucursal Principal\n";
                    text += `Fecha: ${completedSale.date}\n`;
                    text += `Ticket: ${completedSale.id.substring(0,8).toUpperCase()}\n`;
                    text += "--------------------------------\n";
                    text += `Cliente: ${completedSale.customer?.name || 'Público en General'}\n`;
                    if (completedSale.customer?.rfc && completedSale.customer.rfc !== 'XAXX010101000') text += `RFC: ${completedSale.customer.rfc}\n`;
                    text += "--------------------------------\n";
                    completedSale.items.forEach((item: any) => {
                      text += `${item.qty}x ${item.name}\n$${(item.price * item.qty).toFixed(2)}\n`;
                    });
                    text += "--------------------------------\n";
                    if (completedSale.hasDiscount) {
                      text += `Subtotal: $${completedSale.sumProducts.toFixed(2)}\n`;
                      text += `${completedSale.discountLabel || 'Descuento (5%)'}: -$${completedSale.discountAmount.toFixed(2)}\n`;
                    }
                    text += `TOTAL: $${completedSale.total.toFixed(2)}\n`;
                    text += `PAGO: ${(completedSale.payment_method || 'EFECTIVO').toUpperCase()}\n`;
                    text += "--------------------------------\n";
                    text += "Para cambios presente este ticket.\n";
                    text += "¡Gracias por su compra!\n\n\n";
                    const encoded = encodeURI(text);
                    window.location.href = `intent:${encoded}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
                  };

                  try {
                    const canvas = await html2canvas(printElement, {
                      scale: 2,
                      backgroundColor: '#ffffff',
                      useCORS: true,
                      allowTaint: true,
                      logging: false,
                      scrollX: 0,
                      scrollY: 0,
                      windowWidth: document.documentElement.offsetWidth,
                      windowHeight: document.documentElement.offsetHeight,
                      onclone: (clonedDoc) => {
                        const el = clonedDoc.getElementById('printable-ticket');
                        if (el) {
                          el.style.overflow = 'visible';
                          el.style.maxHeight = 'none';
                          el.style.height = 'auto';
                          el.style.backgroundColor = '#ffffff';
                        }
                      }
                    });
                    const imgData = canvas.toDataURL('image/png');
                    const base64Data = imgData.replace(/^data:image\/png;base64,/, '');
                    const encoded = encodeURI(base64Data);
                    window.location.href = `intent:${encoded}#Intent;scheme=rawbt:base64;package=ru.a402d.rawbtprinter;end;`;
                  } catch (err) {
                    console.error('Error al generar ticket para RawBT:', err);
                    try {
                      sendTextFallback();
                    } catch (fallbackErr) {
                      alert('Error al imprimir ticket con RawBT.');
                    }
                  } finally {
                    setPrintingRawBT(false);
                  }
                }} 
                className="w-full py-2 rounded-lg bg-secondary text-on-secondary hover:bg-on-secondary-fixed-variant transition-colors font-medium flex justify-center items-center gap-2 disabled:opacity-50"
              >
                {printingRawBT ? <Loader2 size={18} className="animate-spin" /> : <Receipt size={18} />}
                {printingRawBT ? 'Enviando a RawBT...' : 'Imprimir Bluetooth (Móvil)'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Descuento Personalizado */}
      {showDiscountModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-2xl w-full max-w-md p-6 shadow-xl border border-outline-variant">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-title-md font-bold text-primary flex items-center gap-2">
                <Tag size={20} /> Opciones de Descuento
              </h3>
              <button onClick={() => setShowDiscountModal(false)} className="text-on-surface-variant hover:bg-surface-variant p-1 rounded-full">
                <X size={20} />
              </button>
            </div>

            <p className="text-body-sm text-on-surface-variant mb-4">
              El descuento está desactivado por defecto. Elige si deseas aplicar un 5% rápido o un descuento personalizado para esta venta.
            </p>

            {/* Selector de modo */}
            <div className="grid grid-cols-3 gap-2 mb-6">
              <button
                type="button"
                onClick={() => {
                  setPromoDiscountEnabled(false);
                  setManualDiscountEnabled(false);
                }}
                className={`py-2.5 px-2 rounded-lg border text-xs font-medium transition-all ${
                  !promoDiscountEnabled && !manualDiscountEnabled
                    ? 'border-primary bg-primary-fixed text-primary font-bold shadow-sm'
                    : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-variant'
                }`}
              >
                Sin descuento
              </button>
              <button
                type="button"
                onClick={() => {
                  setPromoDiscountEnabled(true);
                  setManualDiscountEnabled(false);
                }}
                className={`py-2.5 px-2 rounded-lg border text-xs font-medium transition-all ${
                  promoDiscountEnabled && !manualDiscountEnabled
                    ? 'border-primary bg-primary-fixed text-primary font-bold shadow-sm'
                    : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-variant'
                }`}
              >
                Descuento 5%
              </button>
              <button
                type="button"
                onClick={() => {
                  setPromoDiscountEnabled(false);
                  setManualDiscountEnabled(true);
                }}
                className={`py-2.5 px-2 rounded-lg border text-xs font-medium transition-all ${
                  manualDiscountEnabled
                    ? 'border-primary bg-primary-fixed text-primary font-bold shadow-sm'
                    : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-variant'
                }`}
              >
                Personalizado
              </button>
            </div>

            {manualDiscountEnabled && (
              <div className="flex flex-col gap-4 mb-6 bg-surface-container-high p-4 rounded-xl border border-outline-variant">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-bold text-on-surface-variant uppercase">Tipo de Descuento</label>
                  <div className="flex bg-surface rounded-lg p-1 border border-outline-variant">
                    <button
                      onClick={() => setManualDiscountType('percent')}
                      className={`px-3 py-1 text-xs font-bold rounded-md transition-colors ${
                        manualDiscountType === 'percent' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
                      }`}
                    >
                      Porcentaje (%)
                    </button>
                    <button
                      onClick={() => setManualDiscountType('fixed')}
                      className={`px-3 py-1 text-xs font-bold rounded-md transition-colors ${
                        manualDiscountType === 'fixed' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
                      }`}
                    >
                      Monto Fijo ($)
                    </button>
                  </div>
                </div>

                {manualDiscountType === 'percent' ? (
                  <div>
                    <label className="text-xs text-on-surface-variant mb-2 block font-medium">Accesos Rápidos (%)</label>
                    <div className="grid grid-cols-4 gap-2 mb-3">
                      {[5, 10, 15, 20, 25, 30, 40, 50].map((pct) => (
                        <button
                          key={pct}
                          onClick={() => setManualDiscountValue(pct)}
                          className={`py-2 text-xs font-bold rounded-lg border transition-all ${
                            manualDiscountValue === pct
                              ? 'bg-primary text-on-primary border-primary'
                              : 'bg-surface border-outline-variant text-on-surface hover:bg-surface-variant'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                    <label className="text-xs text-on-surface-variant mb-1 block font-medium">Porcentaje Personalizado</label>
                    <div className="relative flex items-center">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={manualDiscountValue}
                        onChange={(e) => setManualDiscountValue(Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)))}
                        className="w-full bg-surface border border-outline-variant rounded-lg h-10 pl-3 pr-8 text-on-surface font-bold text-data-mono outline-none focus:border-primary"
                      />
                      <span className="absolute right-3 font-bold text-on-surface-variant">%</span>
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="text-xs text-on-surface-variant mb-1 block font-medium">Monto a Descontar ($)</label>
                    <div className="relative flex items-center">
                      <span className="absolute left-3 font-bold text-on-surface-variant">$</span>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={manualDiscountValue}
                        onChange={(e) => setManualDiscountValue(Math.max(0, parseFloat(e.target.value) || 0))}
                        className="w-full bg-surface border border-outline-variant rounded-lg h-10 pl-8 pr-3 text-on-surface font-bold text-data-mono outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                )}

                <div className="bg-primary/10 border border-primary/20 rounded-lg p-2 text-center text-xs text-primary font-bold">
                  Descuento estimado: -${(manualDiscountType === 'percent' ? sumProducts * (manualDiscountValue / 100) : Math.min(sumProducts, manualDiscountValue)).toFixed(2)}
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setPromoDiscountEnabled(false);
                  setManualDiscountEnabled(false);
                  setShowDiscountModal(false);
                }}
                className="flex-1 py-3 rounded-lg border border-outline-variant text-on-surface hover:bg-surface-variant text-sm font-medium"
              >
                Quitar Descuento
              </button>
              <button
                type="button"
                onClick={() => setShowDiscountModal(false)}
                className="flex-1 py-3 rounded-lg bg-primary text-on-primary hover:bg-primary/90 text-sm font-medium shadow"
              >
                Aplicar
              </button>
            </div>
          </div>
        </div>
      )}

      {adminAction && (
        <AdminOverrideModal 
          actionName={adminAction.action}
          onCancel={() => setAdminAction(null)}
          onSuccess={() => {
            if (adminAction.action === 'eliminar un producto del carrito') {
              executeRemoveFromCart(adminAction.payload);
            }
          }}
        />
      )}

      {requiresOpening && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-2xl w-full max-w-md p-6 shadow-xl border border-outline-variant">
            <h2 className="text-headline-lg-mobile text-on-surface mb-2">Apertura de Caja</h2>
            <p className="text-body-md text-on-surface-variant mb-6">Debes ingresar el monto inicial de la caja para comenzar a registrar ventas en este turno.</p>
            
            <div className="flex flex-col gap-2 mb-6">
              <label className="text-label-caps text-on-surface-variant">Monto Inicial (Efectivo)</label>
              <div className="relative flex items-center">
                <span className="absolute left-4 text-data-mono text-on-surface-variant">$</span>
                <input 
                  type="number" 
                  value={initialAmount}
                  onChange={(e) => setInitialAmount(e.target.value)}
                  step="0.01"
                  placeholder="0.00"
                  className="w-full bg-surface border border-outline-variant rounded-lg h-14 pl-10 pr-4 text-on-surface focus:ring-primary focus:border-primary text-data-mono text-xl outline-none"
                />
              </div>
            </div>

            <button
              disabled={openingRegister || !initialAmount || isNaN(parseFloat(initialAmount))}
              onClick={handleOpenRegister}
              className="w-full bg-primary text-on-primary h-12 rounded-lg text-title-md flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50"
            >
              {openingRegister ? <Loader2 className="animate-spin" /> : <Monitor size={20} />}
              Abrir Caja
            </button>
          </div>
        </div>
      )}
      {/* Floating Mobile Cart Bar */}
      {cart.length > 0 && (
        <div className="lg:hidden fixed bottom-16 left-0 right-0 z-40 bg-surface-container-lowest border-t-2 border-primary shadow-[0_-6px_20px_rgba(0,0,0,0.2)] p-3 px-4 flex items-center justify-between gap-3 animate-in slide-in-from-bottom duration-200">
          <div className="flex items-center gap-3 cursor-pointer flex-1" onClick={() => setShowMobileCartModal(true)}>
            <div className="relative bg-primary text-on-primary p-2.5 rounded-full shadow shrink-0">
              <ShoppingBag size={20} />
              <span className="absolute -top-1 -right-1 bg-secondary text-on-secondary text-[11px] font-extrabold w-5 h-5 rounded-full flex items-center justify-center border-2 border-surface">
                {totalItems}
              </span>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-on-surface-variant uppercase tracking-wider">Ticket ({totalItems} {totalItems === 1 ? 'ítem' : 'ítems'})</p>
              <p className="text-title-md font-extrabold text-primary text-data-mono">${total.toFixed(2)}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowMobileCartModal(true)}
              className="px-3 py-2.5 bg-surface-variant text-on-surface hover:bg-surface-container-highest font-bold rounded-lg text-xs transition-colors"
            >
              Ver Ticket
            </button>
            <button
              disabled={processingSale}
              onClick={() => setShowMobileCartModal(true)}
              className="px-4 py-2.5 bg-secondary text-on-secondary hover:bg-on-secondary-fixed-variant font-bold rounded-lg text-xs transition-colors shadow flex items-center gap-1.5"
            >
              {processingSale ? <Loader2 className="animate-spin" size={16} /> : <Receipt size={16} />}
              Cobrar (${total.toFixed(2)})
            </button>
          </div>
        </div>
      )}

      {/* Mobile Cart Drawer / Modal */}
      {showMobileCartModal && (
        <div className="lg:hidden fixed inset-0 bg-black/70 backdrop-blur-sm z-[200] flex flex-col justify-end p-0">
          <div className="bg-surface-container-lowest w-full rounded-t-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden border-t border-outline-variant animate-in slide-in-from-bottom duration-300">
            <div className="p-4 bg-primary text-on-primary flex justify-between items-center shrink-0">
              <h3 className="font-bold text-title-md flex items-center gap-2">
                <ShoppingBag size={20} /> Resumen de Venta ({totalItems} {totalItems === 1 ? 'producto' : 'productos'})
              </h3>
              <button 
                onClick={() => setShowMobileCartModal(false)}
                className="hover:bg-primary-fixed hover:text-on-primary-fixed rounded-full p-1 transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-4 border-b border-outline-variant bg-surface/50 flex flex-col gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-primary-fixed flex items-center justify-center text-primary font-bold shrink-0">
                  <User size={18} />
                </div>
                <div className="w-full">
                  <select 
                    value={selectedCustomerId} 
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className="w-full bg-transparent text-label-caps text-on-surface-variant font-bold outline-none cursor-pointer"
                  >
                    <option value="">Seleccionar Cliente...</option>
                    {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              </div>
            </div>

            {/* Cart items scrollable area */}
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3 min-h-[150px]">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileCartModal(false);
                    handleOpenCustomItemModal('Diferencia');
                  }}
                  className="flex-1 py-2 px-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Coins size={14} /> + Diferencia / Abono
                </button>
              </div>
              {cart.map((item) => {
                const origPrice = item.isCustom
                  ? item.price
                  : (item.originalPrice ?? (products.find(p => p.id === item.productId)?.price ?? item.price));
                const isPriceModified = !item.isCustom && Math.abs(origPrice - item.price) > 0.01;

                return (
                  <div key={item.cartItemId} className="flex items-center gap-3 py-2 border-b border-outline-variant border-dashed last:border-0">
                    <div className={`w-12 h-12 rounded-md overflow-hidden flex-shrink-0 flex items-center justify-center ${item.isCustom ? 'bg-emerald-500/15 text-emerald-700 border border-emerald-500/30' : 'bg-surface-variant'}`}>
                      {item.isCustom ? (
                        <Coins size={22} />
                      ) : item.image ? (
                        <img src={item.image} className="w-full h-full object-cover" alt={item.name} />
                      ) : (
                        <ShoppingBag size={20} className="text-primary opacity-50" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h4 className="text-body-sm font-semibold text-on-surface truncate">{item.name}</h4>
                        {item.isCustom && (
                          <span className="shrink-0 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700">
                            Concepto
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <button
                          type="button"
                          onClick={() => handleOpenPriceModal(item)}
                          className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-left transition-all ${
                            isPriceModified
                              ? 'bg-amber-500/10 border-amber-500/40 text-amber-700 dark:text-amber-300 font-bold'
                              : 'bg-surface-container hover:bg-primary-fixed/30 border-outline-variant hover:border-primary text-on-surface-variant hover:text-primary font-medium'
                          }`}
                          title="Haz clic para modificar el precio o separar 1 unidad"
                        >
                          <span className="text-data-mono text-[11px]">${item.price.toFixed(2)}</span>
                          <Edit3 size={11} className="opacity-70" />
                        </button>
                        <span className="text-outline-variant text-[10px]">x{item.qty}</span>
                        {isPriceModified && (
                          <span className="text-[9px] bg-surface-variant text-on-surface-variant px-1 rounded font-medium line-through" title="Precio original de catálogo">
                            ${origPrice.toFixed(2)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 flex-shrink-0">
                      <div className="flex items-center gap-2">
                        <span className="text-data-mono font-bold text-primary">${(item.price * item.qty).toFixed(2)}</span>
                        <button onClick={() => requestRemoveFromCart(item.cartItemId)} className="text-error hover:bg-error-container p-1 rounded-md transition-colors"><Trash2 size={16} /></button>
                      </div>
                      <div className="flex items-center bg-surface-container rounded-full overflow-hidden border border-outline-variant">
                        <button onClick={() => updateQty(item.cartItemId, -1)} className="w-7 h-7 flex items-center justify-center hover:bg-surface-variant text-on-surface"><Minus size={14} /></button>
                        <span className="w-7 text-center text-body-sm font-bold text-[12px]">{item.qty}</span>
                        <button onClick={() => updateQty(item.cartItemId, 1)} className="w-7 h-7 flex items-center justify-center hover:bg-surface-variant text-on-surface"><Plus size={14} /></button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Totals and Checkout */}
            <div className="p-4 bg-surface border-t border-outline-variant shrink-0">
              <div className="mb-3">
                <div className={`w-full py-2 px-3 rounded-lg border transition-all flex items-center justify-between gap-2 ${
                  promoDiscountEnabled && !manualDiscountEnabled
                    ? 'bg-primary/10 border-primary/40 text-primary'
                    : 'bg-surface-container-high border-outline-variant text-on-surface'
                }`}>
                  <label className="flex items-center gap-2 cursor-pointer select-none flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={promoDiscountEnabled && !manualDiscountEnabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setPromoDiscountEnabled(checked);
                        if (checked) setManualDiscountEnabled(false);
                      }}
                      className="w-4 h-4 accent-primary rounded cursor-pointer shrink-0"
                    />
                    <div className="min-w-0">
                      <span className="text-xs font-semibold block leading-tight">
                        Activar descuento (5%)
                      </span>
                      {promoRuleHint && !promoDiscountEnabled && !manualDiscountEnabled && (
                        <span className="text-[10px] font-bold text-primary/80 block">
                          Sugerido: 3+ pzas y &gt; $350
                        </span>
                      )}
                    </div>
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowDiscountModal(true)}
                    className={`shrink-0 text-[10px] px-2 py-1 rounded border font-bold flex items-center gap-1 transition-colors ${
                      manualDiscountEnabled
                        ? 'bg-primary text-on-primary border-primary'
                        : 'bg-surface border-outline-variant text-on-surface-variant'
                    }`}
                  >
                    <Tag size={12} />
                    <span>
                      {manualDiscountEnabled
                        ? (manualDiscountType === 'percent' ? `${manualDiscountValue}%` : `$${manualDiscountValue}`)
                        : 'Otro % / $'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1 mb-3">
                <div className="flex justify-between text-xs text-on-surface-variant">
                  <span>Suma de productos</span>
                  <span className="text-data-mono">${sumProducts.toFixed(2)}</span>
                </div>
                {hasDiscount && (
                   <div className="flex justify-between text-xs text-primary font-bold">
                     <span>{discountLabel}</span>
                     <span className="text-data-mono">-${discountAmount.toFixed(2)}</span>
                   </div>
                )}
                <div className="flex justify-between text-title-md mt-1 pt-1 border-t border-outline-variant font-bold">
                  <span>Total</span>
                  <span className="text-data-mono text-primary">${total.toFixed(2)}</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 mb-3">
                <button onClick={() => setPaymentMethod('Efectivo')} className={`flex flex-col items-center justify-center py-2 rounded-lg border transition-all h-14 ${paymentMethod === 'Efectivo' ? 'border-primary bg-primary-fixed text-primary ring-2 ring-primary ring-opacity-20' : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant'}`}>
                  <Banknote size={18} className="mb-0.5" />
                  <span className="text-label-caps text-[9px]">Efectivo</span>
                </button>
                <button onClick={() => setPaymentMethod('Tarjeta')} className={`flex flex-col items-center justify-center py-2 rounded-lg border transition-all h-14 ${paymentMethod === 'Tarjeta' ? 'border-primary bg-primary-fixed text-primary ring-2 ring-primary ring-opacity-20' : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant'}`}>
                  <CreditCard size={18} className="mb-0.5" />
                  <span className="text-label-caps text-[9px]">Tarjeta</span>
                </button>
                <button onClick={() => setPaymentMethod('Transfer')} className={`flex flex-col items-center justify-center py-2 rounded-lg border transition-all h-14 ${paymentMethod === 'Transfer' ? 'border-primary bg-primary-fixed text-primary ring-2 ring-primary ring-opacity-20' : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant'}`}>
                  <Landmark size={18} className="mb-0.5" />
                  <span className="text-label-caps text-[9px]">Transferencia</span>
                </button>
              </div>

              <div className="flex gap-2">
                <button 
                  disabled={processingSale || processingLayaway || cart.length === 0} 
                  onClick={async () => {
                    await handleCheckout();
                    setShowMobileCartModal(false);
                  }} 
                  className="flex-1 bg-secondary text-on-secondary hover:bg-on-secondary-fixed-variant transition-colors rounded-xl py-3 text-title-md flex items-center justify-center gap-1.5 shadow-lg h-12 disabled:opacity-50 disabled:cursor-not-allowed font-bold"
                >
                  {processingSale ? <Loader2 className="animate-spin" size={18} /> : <Receipt size={18} />}
                  {processingSale ? 'Procesando...' : `Cobrar ($${total.toFixed(2)})`}
                </button>
                <button 
                  disabled={processingSale || processingLayaway || cart.length === 0} 
                  onClick={() => {
                    setShowMobileCartModal(false);
                    handleOpenLayawayModal();
                  }} 
                  className="flex-1 bg-primary text-on-primary hover:bg-primary/90 transition-colors rounded-xl py-3 text-title-md flex items-center justify-center gap-1.5 shadow-lg h-12 disabled:opacity-50 disabled:cursor-not-allowed font-bold"
                >
                  <Bookmark size={18} />
                  Apartar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Modal para Crear Apartado */}
      {showLayawayModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[200] p-4">
          <div className="bg-surface-container-lowest rounded-2xl w-full max-w-md p-6 shadow-2xl border border-outline-variant">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-title-md font-bold text-primary flex items-center gap-2">
                <Bookmark size={22} /> Sistema de Apartado
              </h3>
              <button onClick={() => setShowLayawayModal(false)} className="text-on-surface-variant hover:bg-surface-variant p-1 rounded-full">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleCreateLayaway} className="space-y-4">
              <div>
                <label className="block text-body-sm font-semibold text-on-surface mb-1">Nombre del Cliente *</label>
                <input
                  type="text"
                  value={layawayCustomerName}
                  onChange={(e) => setLayawayCustomerName(e.target.value)}
                  placeholder="Ej: Juan Pérez"
                  required
                  className="w-full p-3 border border-outline-variant rounded-xl bg-surface focus:ring-2 focus:ring-primary outline-none text-body-sm"
                />
              </div>

              <div>
                <label className="block text-body-sm font-semibold text-on-surface mb-1">Teléfono (Opcional)</label>
                <input
                  type="tel"
                  value={layawayCustomerPhone}
                  onChange={(e) => setLayawayCustomerPhone(e.target.value)}
                  placeholder="Ej: 5512345678"
                  className="w-full p-3 border border-outline-variant rounded-xl bg-surface focus:ring-2 focus:ring-primary outline-none text-body-sm"
                />
              </div>

              <div>
                <label className="block text-body-sm font-semibold text-on-surface mb-1 flex items-center gap-1.5">
                  <Clock size={16} className="text-primary" /> Fecha y Hora del Apartado (Opcional)
                </label>
                <input
                  type="datetime-local"
                  value={layawayDate}
                  onChange={(e) => setLayawayDate(e.target.value)}
                  className="w-full p-2.5 border border-outline-variant rounded-xl bg-surface focus:ring-2 focus:ring-primary outline-none text-body-sm font-mono cursor-pointer"
                />
                <p className="text-[11px] text-on-surface-variant mt-1">
                  💡 Por defecto asigna el horario actual o la fecha seleccionada en el punto de venta.
                </p>
              </div>

              <div className="bg-surface p-3 rounded-xl border border-outline-variant space-y-2 text-body-sm">
                <div className="flex justify-between font-bold text-on-surface">
                  <span>Total de la Compra:</span>
                  <span className="text-data-mono font-extrabold">${total.toFixed(2)}</span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant mb-1">Monto a Cuenta (Anticipo / Enganche) *</label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3 font-bold text-on-surface-variant">$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      max={total}
                      value={layawayDeposit}
                      onChange={(e) => setLayawayDeposit(e.target.value)}
                      placeholder="Ej: 200.00"
                      required
                      className="w-full pl-8 pr-3 py-2 border border-outline-variant rounded-lg bg-surface-container-lowest focus:ring-2 focus:ring-primary outline-none font-mono font-bold text-lg text-emerald-600"
                    />
                  </div>
                </div>

                {parseFloat(layawayDeposit) > 0 && parseFloat(layawayDeposit) <= total && (
                  <div className="pt-2 border-t border-dashed border-outline-variant space-y-1">
                    <div className="flex justify-between text-primary font-extrabold text-body-md">
                      <span>Resta Pendiente:</span>
                      <span className="text-data-mono">${Math.max(0, total - parseFloat(layawayDeposit)).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between text-[11px] text-amber-700 font-semibold">
                      <span className="flex items-center gap-1"><Clock size={12}/> Vence en 1 mes:</span>
                      <span>{new Date(Date.now() + 30*24*60*60*1000).toLocaleDateString('es-MX')}</span>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-body-sm font-semibold text-on-surface mb-1">Método de Pago del Anticipo</label>
                <div className="grid grid-cols-3 gap-2">
                  {['Efectivo', 'Tarjeta', 'Transfer'].map(m => (
                    <button
                      type="button"
                      key={m}
                      onClick={() => setPaymentMethod(m)}
                      className={`py-2 rounded-lg border text-xs font-bold transition-all ${
                        paymentMethod === m
                          ? 'border-primary bg-primary-fixed text-primary'
                          : 'border-outline-variant bg-surface text-on-surface-variant'
                      }`}
                    >
                      {m === 'Transfer' ? 'Transferencia' : m}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowLayawayModal(false)}
                  className="flex-1 py-3 border border-outline-variant rounded-xl font-semibold hover:bg-surface-variant text-body-sm"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={processingLayaway}
                  className="flex-1 py-3 bg-primary text-on-primary rounded-xl font-bold hover:bg-primary/90 flex justify-center items-center gap-2 text-body-sm"
                >
                  {processingLayaway ? <Loader2 className="animate-spin" size={18} /> : 'Generar Apartado'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Ticket de Apartado Generado */}
      {completedLayaway && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[200] flex items-center justify-center p-4">
          <div className="bg-surface-container-lowest w-full max-w-sm rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-4 bg-primary text-on-primary flex justify-between items-center shrink-0">
              <h3 className="font-bold flex items-center gap-2"><Bookmark size={20}/> Nota de Apartado</h3>
              <button onClick={() => setCompletedLayaway(null)} className="hover:bg-primary-fixed hover:text-on-primary-fixed rounded-full p-1"><X size={20}/></button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 font-mono text-sm bg-white text-black notranslate" translate="no" id="printable-layaway-pos-ticket">
              <div className="text-center mb-4 pb-4 border-b border-black/20 flex flex-col items-center">
                <img 
                  src={RAIMEN_LOGO_BASE64} 
                  alt="RAIMEN" 
                  style={{ maxWidth: '60px', maxHeight: '60px', width: '60px', height: '60px', objectFit: 'contain', margin: '0 auto 8px auto', display: 'block' }}
                  className="w-14 h-14 object-contain mx-auto mb-2" 
                />
                <h2 className="text-xl font-bold notranslate" translate="no">RAIMEN STORE</h2>
                <p className="font-bold text-sm notranslate" translate="no">--- NOTA DE APARTADO ---</p>
                <p>Folio: {completedLayaway.code}</p>
                <p>Fecha: {completedLayaway.date}</p>
                <p className="font-bold text-red-600">Fecha Límite: {completedLayaway.expiration_date}</p>
              </div>

              <div className="mb-4 pb-4 border-b border-black/20">
                <p><span className="font-bold">Cliente:</span> {completedLayaway.customer_name}</p>
                {completedLayaway.customer_phone && <p><span className="font-bold">Teléfono:</span> {completedLayaway.customer_phone}</p>}
              </div>

              <div className="border-t border-b border-black/20 py-2 mb-4">
                <table className="w-full text-xs notranslate" translate="no">
                  <thead>
                    <tr className="text-left border-b border-black/20"><th className="pb-1">Cant</th><th className="pb-1">Producto</th><th className="text-right pb-1">Importe</th></tr>
                  </thead>
                  <tbody>
                    {completedLayaway.items.map((item: any, idx: number) => (
                      <tr key={item.cartItemId || `${item.id}-${idx}`}>
                        <td className="align-top py-1 pr-2">{item.qty}</td>
                        <td className="align-top py-1">{item.name}</td>
                        <td className="align-top text-right py-1">${(item.price * item.qty).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-1 text-xs mb-4 pb-4 border-b border-black/20">
                <div className="flex justify-between font-bold text-sm">
                  <span>TOTAL DE LA COMPRA:</span>
                  <span>${completedLayaway.total.toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-bold text-emerald-700">
                  <span>MONTO A CUENTA:</span>
                  <span>${completedLayaway.deposit.toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-extrabold text-base pt-1 border-t border-dashed border-black/30 text-primary">
                  <span>RESTA PENDIENTE:</span>
                  <span>${completedLayaway.remaining.toFixed(2)}</span>
                </div>
              </div>

              <div className="text-center mt-4 text-[10px] text-black/80 notranslate" translate="no">
                <p className="font-bold">¡IMPORTANTE!</p>
                <p>El cliente tiene 1 mes a partir de la fecha de expedición para liquidar su apartado.</p>
                <p className="mt-2 font-semibold">¡Gracias por su compra!</p>
              </div>
            </div>

            <div className="p-4 bg-surface-container-low border-t border-outline-variant flex flex-col gap-3 shrink-0">
              <div className="flex gap-2">
                <button onClick={() => setCompletedLayaway(null)} className="py-2 px-3 rounded-lg border border-outline-variant text-on-surface hover:bg-surface-variant transition-colors font-medium">Nuevo</button>
                <button onClick={() => {
                  const printContent = document.getElementById('printable-layaway-pos-ticket');
                  const win = window.open('', '', 'width=320,height=600');
                  if (win && printContent) {
                    win.document.write('<html lang="es" class="notranslate" translate="no"><head><title>Imprimir Nota de Apartado</title><meta name="google" content="notranslate"><style>@page { size: auto; margin: 0; } body { font-family: monospace; font-size: 12px; margin: 0; padding: 10px; } img { max-width: 60px !important; max-height: 60px !important; width: 60px !important; height: 60px !important; object-fit: contain !important; margin: 0 auto 8px auto !important; display: block !important; } table { width: 100%; border-collapse: collapse; } th { text-align: left; border-bottom: 1px dashed #000; } td { padding-top: 4px; } .text-right { text-align: right; } .text-center { text-align: center; } .font-bold { font-weight: bold; } .font-semibold { font-weight: 600; } .text-xl { font-size: 16px; } .text-lg { font-size: 14px; } .border-t { border-top: 1px dashed #000; } .border-b { border-bottom: 1px dashed #000; }</style></head><body class="notranslate" translate="no">');
                    win.document.write(printContent.innerHTML);
                    win.document.write('</body></html>');
                    win.document.close();
                    win.focus();
                    setTimeout(() => { win.print(); win.close(); }, 250);
                  }
                }} className="flex-1 py-2 rounded-lg bg-primary text-on-primary hover:bg-primary/90 transition-colors font-medium flex justify-center items-center gap-1.5 text-xs">
                  <Receipt size={16} /> Web
                </button>
                <button onClick={() => {
                  const phone = completedLayaway.customer_phone?.replace(/\D/g, '') || '';
                  const text = encodeURIComponent(
                    `Hola ${completedLayaway.customer_name}! Tu nota de apartado en *RAIMEN STORE* ha sido registrada con Folio: *${completedLayaway.code}*.\n` +
                    `Total: $${completedLayaway.total.toFixed(2)}\n` +
                    `Abonado: $${completedLayaway.deposit.toFixed(2)}\n` +
                    `Resta pendiente: $${completedLayaway.remaining.toFixed(2)}\n` +
                    `Fecha límite: ${completedLayaway.expiration_date}\n\n` +
                    `Puedes consultar tu apartado y catálogo en:\nhttps://raimen.vercel.app/#tienda?codigo=${completedLayaway.code}`
                  );
                  window.open(`https://api.whatsapp.com/send?${phone ? `phone=${phone}&` : ''}text=${text}`, '_blank');
                }} className="flex-1 py-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition-colors font-medium flex justify-center items-center gap-1.5 text-xs shadow-sm">
                  <Share2 size={16} /> WhatsApp
                </button>
              </div>
              <button 
                disabled={printingRawBT}
                onClick={async () => {
                  const ticketEl = document.getElementById('printable-layaway-pos-ticket');
                  if (!ticketEl) return;
                  setPrintingRawBT(true);

                  const sendTextFallback = () => {
                    let text = "RAIMEN STORE\n";
                    text += "--- NOTA DE APARTADO ---\n";
                    text += `Folio: ${completedLayaway.code}\n`;
                    text += `Fecha: ${completedLayaway.date}\n`;
                    text += `Fecha Limite: ${completedLayaway.expiration_date}\n`;
                    text += "--------------------------------\n";
                    text += `Cliente: ${completedLayaway.customer_name}\n`;
                    if (completedLayaway.customer_phone) text += `Tel: ${completedLayaway.customer_phone}\n`;
                    text += "--------------------------------\n";
                    completedLayaway.items.forEach((item: any) => {
                      text += `${item.qty}x ${item.name}\n$${(item.price * item.qty).toFixed(2)}\n`;
                    });
                    text += "--------------------------------\n";
                    text += `TOTAL COMPRA: $${completedLayaway.total.toFixed(2)}\n`;
                    text += `MONTO A CUENTA: $${completedLayaway.deposit.toFixed(2)}\n`;
                    text += `RESTA PENDIENTE: $${completedLayaway.remaining.toFixed(2)}\n`;
                    text += "--------------------------------\n";
                    text += "Tiene 1 mes a partir de expedicion\npara liquidar su apartado.\n";
                    text += "¡Gracias por su compra!\n\n\n";
                    const encoded = encodeURI(text);
                    window.location.href = `intent:${encoded}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
                  };

                  try {
                    const canvas = await html2canvas(ticketEl, {
                      scale: 2,
                      backgroundColor: '#ffffff',
                      useCORS: true,
                      allowTaint: true,
                      logging: false,
                      scrollX: 0,
                      scrollY: 0,
                      windowWidth: document.documentElement.offsetWidth,
                      windowHeight: document.documentElement.offsetHeight,
                      onclone: (clonedDoc) => {
                        const el = clonedDoc.getElementById('printable-layaway-pos-ticket');
                        if (el) {
                          el.style.overflow = 'visible';
                          el.style.maxHeight = 'none';
                          el.style.height = 'auto';
                          el.style.backgroundColor = '#ffffff';
                        }
                      }
                    });
                    const base64Data = canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
                    const encoded = encodeURI(base64Data);
                    window.location.href = `intent:${encoded}#Intent;scheme=rawbt:base64;package=ru.a402d.rawbtprinter;end;`;
                  } catch (err) {
                    console.error('Error generando ticket gráfico para RawBT:', err);
                    try {
                      sendTextFallback();
                    } catch (fallbackErr) {
                      toast.error('Error al preparar ticket para RawBT');
                    }
                  } finally {
                    setPrintingRawBT(false);
                  }
                }} 
                className="w-full py-2 rounded-lg bg-secondary text-on-secondary hover:bg-on-secondary-fixed-variant transition-colors font-medium flex justify-center items-center gap-2 disabled:opacity-50"
              >
                {printingRawBT ? <Loader2 size={18} className="animate-spin" /> : <Receipt size={18} />} 
                {printingRawBT ? 'Enviando a RawBT...' : 'Imprimir Bluetooth (Móvil)'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal para Modificar Precio de Producto en Carrito */}
      {editingPriceItem && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[220] p-4 animate-in fade-in duration-150">
          <div className="bg-surface-container-lowest rounded-2xl w-full max-w-sm p-5 shadow-2xl border border-outline-variant">
            <div className="flex justify-between items-center mb-3">
              <h3 className="text-title-md font-bold text-primary flex items-center gap-2">
                <Edit3 size={18} /> Modificar Precio Unitario
              </h3>
              <button 
                type="button" 
                onClick={() => setEditingPriceItem(null)} 
                className="text-on-surface-variant hover:bg-surface-variant p-1 rounded-full transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex items-center gap-3 p-3 bg-surface-container-high rounded-xl mb-4 border border-outline-variant/60">
              {editingPriceItem.isCustom ? (
                <div className="w-12 h-12 rounded-lg bg-emerald-500/15 text-emerald-700 flex items-center justify-center shrink-0">
                  <Coins size={22} />
                </div>
              ) : editingPriceItem.image ? (
                <img src={editingPriceItem.image} alt={editingPriceItem.name} className="w-12 h-12 object-cover rounded-lg shrink-0" />
              ) : (
                <div className="w-12 h-12 rounded-lg bg-surface-variant flex items-center justify-center shrink-0">
                  <ShoppingBag size={20} className="text-primary" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-body-sm font-bold text-on-surface truncate">{editingPriceItem.name}</p>
                <p className="text-[10px] text-on-surface-variant font-mono">SKU: {editingPriceItem.sku}</p>
                {!editingPriceItem.isCustom && (
                  <p className="text-[11px] text-on-surface-variant mt-0.5">
                    Precio de Catálogo: <strong className="text-on-surface font-mono">${editingPriceItem.originalPrice.toFixed(2)}</strong>
                  </p>
                )}
              </div>
            </div>

            <form onSubmit={handleSavePriceModal} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-on-surface-variant uppercase mb-1.5">
                  Nuevo Precio Unitario ($)
                </label>
                <div className="relative flex items-center">
                  <span className="absolute left-3.5 text-lg font-bold text-primary">$</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    autoFocus
                    required
                    value={newPriceInput}
                    onChange={(e) => setNewPriceInput(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    className="w-full bg-surface border-2 border-primary rounded-xl h-12 pl-9 pr-4 text-on-surface font-mono font-bold text-xl outline-none focus:ring-2 focus:ring-primary/20"
                    placeholder="0.00"
                  />
                </div>
              </div>

              {editingPriceItem.qty > 1 && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={splitSingleUnit}
                    onChange={(e) => setSplitSingleUnit(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-amber-600 rounded cursor-pointer"
                  />
                  <div className="text-xs leading-snug">
                    <span className="font-bold text-amber-800 block">Aplicar solo a 1 unidad (separar línea)</span>
                    <span className="text-amber-700/90 text-[11px]">
                      Deja {editingPriceItem.qty - 1} {editingPriceItem.qty - 1 === 1 ? 'unidad' : 'unidades'} a ${editingPriceItem.currentPrice.toFixed(2)} y crea una línea aparte para 1 unidad con este nuevo precio.
                    </span>
                  </div>
                </label>
              )}

              {/* Accesos rápidos de descuento */}
              {!editingPriceItem.isCustom && (
                <div>
                  <label className="block text-[11px] font-semibold text-on-surface-variant mb-1.5">
                    Descuentos rápidos o restablecer:
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[5, 10, 15, 20].map((pct) => {
                      const discounted = Math.max(0, editingPriceItem.originalPrice * (1 - pct / 100));
                      return (
                        <button
                          type="button"
                          key={pct}
                          onClick={() => setNewPriceInput(discounted.toFixed(2))}
                          className="py-1.5 text-[11px] font-bold rounded-lg border border-outline-variant bg-surface hover:bg-primary-fixed hover:border-primary hover:text-primary transition-all text-on-surface"
                        >
                          -{pct}%
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setNewPriceInput(editingPriceItem.originalPrice.toFixed(2))}
                      className="text-[11px] text-primary hover:underline font-semibold flex items-center gap-1"
                    >
                      <RotateCcw size={12} /> Restablecer precio original (${editingPriceItem.originalPrice.toFixed(2)})
                    </button>
                  </div>
                </div>
              )}

              {/* Vista previa de subtotal del artículo */}
              {(() => {
                const parsed = parseFloat(newPriceInput);
                const validP = !isNaN(parsed) && parsed >= 0 ? parsed : 0;
                const previewQty = splitSingleUnit ? 1 : editingPriceItem.qty;
                return (
                  <div className="bg-surface p-2.5 rounded-lg border border-outline-variant text-body-sm flex justify-between items-center">
                    <span className="text-on-surface-variant text-xs">Subtotal ({previewQty} {previewQty === 1 ? 'unidad' : 'unidades'}):</span>
                    <span className="font-mono font-bold text-primary text-sm">${(validP * previewQty).toFixed(2)}</span>
                  </div>
                );
              })()}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingPriceItem(null)}
                  className="flex-1 py-2.5 rounded-xl border border-outline-variant text-on-surface hover:bg-surface-variant text-body-sm font-semibold transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-primary text-on-primary hover:bg-primary/90 text-body-sm font-bold shadow-md transition-colors flex items-center justify-center gap-1.5"
                >
                  <Check size={16} /> Guardar Precio
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal para Definir Precio al Añadir Producto */}
      {pendingAddProduct && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[220] p-4 animate-in fade-in duration-150">
          <div className="bg-surface-container-lowest rounded-2xl w-full max-w-sm p-5 shadow-2xl border border-outline-variant">
            <div className="flex justify-between items-center mb-3">
              <h3 className="text-title-md font-bold text-primary flex items-center gap-2">
                <DollarSign size={18} /> Asignar Precio a la Cuenta
              </h3>
              <button 
                type="button" 
                onClick={() => setPendingAddProduct(null)} 
                className="text-on-surface-variant hover:bg-surface-variant p-1 rounded-full transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex items-center gap-3 p-3 bg-surface-container-high rounded-xl mb-4 border border-outline-variant/60">
              {pendingAddProduct.image ? (
                <img src={pendingAddProduct.image} alt={pendingAddProduct.name} className="w-12 h-12 object-cover rounded-lg shrink-0" />
              ) : (
                <div className="w-12 h-12 rounded-lg bg-surface-variant flex items-center justify-center shrink-0">
                  <ShoppingBag size={20} className="text-primary" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-body-sm font-bold text-on-surface truncate">{pendingAddProduct.name}</p>
                <p className="text-[10px] text-on-surface-variant font-mono">SKU: {pendingAddProduct.sku}</p>
                <p className="text-[11px] text-on-surface-variant mt-0.5">
                  Precio de Catálogo: <strong className="text-on-surface font-mono">${pendingAddProduct.price.toFixed(2)}</strong>
                </p>
              </div>
            </div>

            <form onSubmit={handleConfirmPendingAdd} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-on-surface-variant uppercase mb-1.5">
                  Precio Unitario para el Cliente ($)
                </label>
                <div className="relative flex items-center">
                  <span className="absolute left-3.5 text-lg font-bold text-primary">$</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    autoFocus
                    required
                    value={pendingPriceInput}
                    onChange={(e) => setPendingPriceInput(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    className="w-full bg-surface border-2 border-primary rounded-xl h-12 pl-9 pr-4 text-on-surface font-mono font-bold text-xl outline-none focus:ring-2 focus:ring-primary/20"
                    placeholder="0.00"
                  />
                </div>
              </div>

              {/* Accesos rápidos de descuento */}
              <div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[5, 10, 15, 20].map((pct) => {
                    const discounted = Math.max(0, pendingAddProduct.price * (1 - pct / 100));
                    return (
                      <button
                        type="button"
                        key={pct}
                        onClick={() => setPendingPriceInput(discounted.toFixed(2))}
                        className="py-1.5 text-[11px] font-bold rounded-lg border border-outline-variant bg-surface hover:bg-primary-fixed hover:border-primary hover:text-primary transition-all text-on-surface"
                      >
                        -{pct}%
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1.5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setPendingPriceInput(pendingAddProduct.price.toFixed(2))}
                    className="text-[11px] text-primary hover:underline font-semibold flex items-center gap-1"
                  >
                    <RotateCcw size={12} /> Usar precio de catálogo (${pendingAddProduct.price.toFixed(2)})
                  </button>
                </div>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingAddProduct(null)}
                  className="flex-1 py-2.5 rounded-xl border border-outline-variant text-on-surface hover:bg-surface-variant text-body-sm font-semibold transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-primary text-on-primary hover:bg-primary/90 text-body-sm font-bold shadow-md transition-colors flex items-center justify-center gap-1.5"
                >
                  <Plus size={16} /> Añadir a la Cuenta
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal para Añadir Diferencia / Abono / Concepto Libre */}
      {showCustomItemModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[220] p-4 animate-in fade-in duration-150">
          <div className="bg-surface-container-lowest rounded-2xl w-full max-w-md p-5 shadow-2xl border border-outline-variant">
            <div className="flex justify-between items-center mb-3">
              <h3 className="text-title-md font-bold text-emerald-700 flex items-center gap-2">
                <Coins size={20} /> Añadir Diferencia / Abono
              </h3>
              <button
                type="button"
                onClick={() => setShowCustomItemModal(false)}
                className="text-on-surface-variant hover:bg-surface-variant p-1 rounded-full transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-on-surface-variant mb-4">
              Agrega una diferencia de cambio, abono sin apartar producto específico o cualquier concepto libre directamente al ticket actual.
            </p>

            {/* Accesos rápidos de concepto */}
            <div className="mb-4">
              <label className="block text-[11px] font-bold text-on-surface-variant uppercase mb-1.5">
                Accesos Rápidos:
              </label>
              <div className="flex flex-wrap gap-1.5">
                {['Diferencia', 'Abono sin apartado', 'Diferencia de cambio', 'Anticipo'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCustomItemName(preset)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                      customItemName === preset
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-surface border-outline-variant text-on-surface hover:border-emerald-500 hover:text-emerald-700'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleAddCustomItem} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-on-surface-variant uppercase mb-1">
                  Concepto / Consigna *
                </label>
                <input
                  type="text"
                  required
                  value={customItemName}
                  onChange={(e) => setCustomItemName(e.target.value)}
                  placeholder="Ej. Diferencia, Abono cliente, etc."
                  className="w-full bg-surface border border-outline-variant focus:border-emerald-600 rounded-xl h-11 px-3 text-body-sm font-semibold text-on-surface outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-bold text-on-surface-variant uppercase mb-1">
                    Monto ($) *
                  </label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3.5 text-lg font-bold text-emerald-700">$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      autoFocus
                      value={customItemPrice}
                      onChange={(e) => setCustomItemPrice(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-surface border-2 border-emerald-600 rounded-xl h-12 pl-9 pr-3 text-on-surface font-mono font-bold text-xl outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-on-surface-variant uppercase mb-1">
                    Cant.
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={customItemQty}
                    onChange={(e) => setCustomItemQty(e.target.value)}
                    className="w-full bg-surface border border-outline-variant focus:border-emerald-600 rounded-xl h-12 px-3 text-center font-mono font-bold text-lg text-on-surface outline-none"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCustomItemModal(false)}
                  className="flex-1 py-2.5 rounded-xl border border-outline-variant text-on-surface hover:bg-surface-variant text-body-sm font-semibold transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 text-body-sm font-bold shadow-md transition-colors flex items-center justify-center gap-1.5"
                >
                  <Plus size={16} /> Añadir al Ticket
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Rápido para Registrar Nuevo Producto sin salir de Ventas */}
      {showQuickProductModal && (
        <ProductModal
          onClose={() => setShowQuickProductModal(false)}
          defaultBranchId={sessionUser.branch_id || ''}
          showAddToCartOption={true}
          onSuccess={async (createdProduct, shouldAddToCart) => {
            await fetchProducts();
            if (shouldAddToCart && createdProduct) {
              if (Number(createdProduct.stock) > 0) {
                addToCart(createdProduct);
              } else {
                alert('El producto se guardó con stock 0, por lo que no se añadió automáticamente al ticket.');
              }
            }
          }}
        />
      )}
    </main>
  );
}
