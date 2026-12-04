/* =========================================
   MORÓN MADRID — CARRITO
========================================= */

(function () {
  "use strict";

  const STORAGE_KEY = "mm_cart";
  const COUPON_STORAGE_KEY = "mm_cart_coupon";
  const CART_CURRENCY = "es-AR";
  const API_URL = "https://moron-madrid-api.moronmadrid.workers.dev";
  const CHECKOUT_URL = "/shop/checkout.html";

  let cart = loadCart();
  let appliedCoupon = null;
  let couponLoading = false;

  /* =========================================
     UTILIDADES
  ========================================= */

  function loadCart() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  }

  function saveCart() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
    updateCartCount();
  }

  function formatPrice(price) {
    return "$ " + Number(price).toLocaleString(CART_CURRENCY);
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[char]);
  }

  function getItemKey(productId, variantId) {
    return `${productId}::${variantId || "unico"}`;
  }

  function getCartCount() {
    return cart.reduce((total, item) => total + item.quantity, 0);
  }

  function getSubtotal() {
    return cart.reduce(
      (total, item) => total + item.price * item.quantity,
      0
    );
  }

  function getDiscount() {
    return appliedCoupon
      ? Number(appliedCoupon.discount_amount) || 0
      : 0;
  }

  function getTotal() {
    return Math.max(0, getSubtotal() - getDiscount());
  }

  function invalidateCoupon() {
    appliedCoupon = null;
    localStorage.removeItem(COUPON_STORAGE_KEY);
  }

  function saveCouponCode(code) {
    if (code) {
      localStorage.setItem(COUPON_STORAGE_KEY, code);
    } else {
      localStorage.removeItem(COUPON_STORAGE_KEY);
    }
  }

  /* =========================================
     ESTILOS
  ========================================= */

  function injectStyles() {
    if (document.getElementById("mm-cart-styles")) return;

    const style = document.createElement("style");
    style.id = "mm-cart-styles";

    style.textContent = `
      .mm-cart-overlay {
        position: fixed;
        inset: 0;
        background: rgba(0,0,0,.28);
        z-index: 99990;
        opacity: 0;
        visibility: hidden;
        transition: opacity .3s ease, visibility .3s ease;
      }

      .mm-cart-overlay.is-open {
        opacity: 1;
        visibility: visible;
      }

      .mm-cart-drawer {
        position: fixed;
        top: 0;
        right: 0;
        width: min(440px, 100%);
        height: 100dvh;
        background: #f5f5f5;
        color: #000;
        z-index: 99991;
        display: flex;
        flex-direction: column;
        transform: translateX(100%);
        transition: transform .35s ease;
        font-family: Inter, Arial, sans-serif;
        font-size: .8rem;
        font-weight: 300;
      }

      .mm-cart-drawer.is-open {
        transform: translateX(0);
      }

      .mm-cart-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 24px;
        border-bottom: 1px solid #ddd;
      }

      .mm-cart-header h2 {
        margin: 0;
        font-size: .85rem;
        font-weight: 400;
        text-transform: lowercase;
      }

      .mm-cart-close {
        border: 0;
        background: none;
        font-size: 25px;
        cursor: pointer;
        padding: 0 4px;
        color: #000;
      }

      .mm-cart-items {
        flex: 1;
        overflow-y: auto;
        padding: 20px 24px;
      }

      .mm-cart-empty {
        text-align: center;
        padding: 60px 10px;
        font-size: .8rem;
      }

      .mm-cart-item {
        display: grid;
        grid-template-columns: 90px 1fr;
        gap: 16px;
        padding-bottom: 20px;
        margin-bottom: 20px;
        border-bottom: 1px solid #ddd;
      }

      .mm-cart-item img {
        width: 90px;
        aspect-ratio: 3 / 4;
        object-fit: cover;
        background: #eee;
      }

      .mm-cart-item-info {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 7px;
      }

      .mm-cart-item-name {
        font-size: .8rem;
        text-transform: lowercase;
      }

      .mm-cart-item-size,
      .mm-cart-item-price {
        font-size: .75rem;
      }

      .mm-cart-item-actions {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-top: 5px;
      }

      .mm-cart-quantity {
        display: flex;
        align-items: center;
        gap: 12px;
        border: 1px solid #ccc;
        padding: 4px 9px;
      }

      .mm-cart-quantity button,
      .mm-cart-remove {
        border: 0;
        background: none;
        color: #000;
        cursor: pointer;
        font: inherit;
      }

      .mm-cart-remove {
        text-decoration: underline;
        font-size: .7rem;
      }

      .mm-cart-footer {
        padding: 20px 24px 26px;
        border-top: 1px solid #ddd;
      }

      .mm-cart-coupon {
        margin-bottom: 18px;
      }

      .mm-cart-coupon-label {
        display: block;
        margin-bottom: 8px;
        font-size: .75rem;
      }

      .mm-cart-coupon-row {
        display: flex;
        gap: 8px;
      }

      .mm-cart-coupon-input {
        flex: 1;
        min-width: 0;
        padding: 11px;
        border: 1px solid #ccc;
        border-radius: 0;
        background: transparent;
        color: #000;
        font: inherit;
        font-size: .75rem;
        text-transform: uppercase;
      }

      .mm-cart-coupon-input:focus {
        outline: 1px solid #000;
      }

      .mm-cart-coupon-button {
        padding: 10px 14px;
        border: 1px solid #000;
        background: #000;
        color: #fff;
        font: inherit;
        font-size: .75rem;
        cursor: pointer;
      }

      .mm-cart-coupon-button:disabled {
        opacity: .5;
        cursor: wait;
      }

      .mm-cart-coupon-message {
        margin: 8px 0 0;
        font-size: .7rem;
        line-height: 1.4;
      }

      .mm-cart-coupon-message.success {
        color: #287a3d;
      }

      .mm-cart-coupon-message.error {
        color: #b3261e;
      }

      .mm-cart-coupon-applied {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
        font-size: .75rem;
        margin-bottom: 18px;
      }

      .mm-cart-coupon-remove {
        border: 0;
        background: none;
        text-decoration: underline;
        cursor: pointer;
        font: inherit;
      }

      .mm-cart-summary-row {
        display: flex;
        justify-content: space-between;
        margin-bottom: 10px;
        font-size: .8rem;
      }

      .mm-cart-summary-row.discount {
        color: #287a3d;
      }

      .mm-cart-subtotal {
        display: flex;
        justify-content: space-between;
        margin-bottom: 18px;
        font-size: .9rem;
        border-top: 1px solid #ddd;
        padding-top: 14px;
      }

      .mm-cart-note {
        font-size: .7rem;
        color: #555;
        margin: 0 0 16px;
        line-height: 1.5;
      }

      .mm-cart-checkout {
        display: block;
        width: 100%;
        padding: 15px 18px;
        border: 1px solid #000;
        background: #000;
        color: #fff;
        font-family: inherit;
        font-size: .8rem;
        font-weight: 400;
        text-align: center;
        text-transform: lowercase;
        cursor: pointer;
        transition: background .2s ease, color .2s ease;
      }

      .mm-cart-checkout:hover:not(:disabled) {
        background: transparent;
        color: #000;
      }

      .mm-cart-checkout:disabled {
        opacity: .4;
        cursor: not-allowed;
      }

      .mm-cart-count {
        position: absolute;
        top: -3px;
        right: -3px;
        min-width: 13px;
        height: 13px;
        padding: 0 3px;
        border-radius: 999px;
        background: #dcd63b;
        color: #000;
        font-size: 8px;
        display: flex;
        justify-content: center;
        align-items: center;
        line-height: 1;
        box-sizing: border-box;
      }

      .cart-icon {
        position: relative;
      }

      @media (max-width: 700px) {
        .mm-cart-drawer {
          width: 100%;
        }

        /* Divisores negros a todo el ancho del drawer */
        .mm-cart-header,
        .mm-cart-item,
        .mm-cart-footer,
        .mm-cart-subtotal {
          border-color: #000!important;
        }

        .mm-cart-item {
          width: calc(100% + 48px);
          margin: 0 0 0 -24px;
          padding: 0;
          grid-template-columns: 90px minmax(0, 1fr);
          gap: 0;
          align-items: stretch;
          border-top: 1px solid #000!important;
          border-bottom: 1px solid #000!important;
          box-sizing: border-box;
        }

        .mm-cart-item img {
          display: block;
          width: 90px;
          height: 120px;
          aspect-ratio: auto;
          object-fit: cover;
          align-self: stretch;
        }

        .mm-cart-item-info {
          min-width: 0;
          min-height: 120px;
          padding: 10px 24px 10px 14px;
          align-items: stretch;
          box-sizing: border-box;
        }

        .mm-cart-item-actions {
          width: calc(100% + 24px);
          margin: auto -24px 0 0;
          gap: 0;
          align-items: stretch;
        }

        .mm-cart-quantity,
        .mm-cart-remove {
          flex: 0 0 50%;
          width: 50%;
          min-width: 0;
          min-height: 30px;
          justify-content: space-evenly;
          box-sizing: border-box;
          text-align: center;
        }

        .mm-cart-quantity {
          padding: 4px 2px;
          gap: 4px;
          border: 1px solid #000;
        }

        .mm-cart-remove {
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0 4px;
          border: 1px solid #000;
          border-left: 0;
          text-decoration: underline;
        }

        .mm-cart-subtotal {
          width: calc(100% + 48px);
          margin-left: -24px;
          padding-left: 24px;
          padding-right: 24px;
          box-sizing: border-box;
        }

        /* Código de descuento: dos mitades exactas a todo el ancho */
        .mm-cart-coupon-row {
          width: calc(100% + 48px);
          margin-left: -24px;
          gap: 0;
          box-sizing: border-box;
        }

        .mm-cart-coupon-input,
        .mm-cart-coupon-button {
          flex: 0 0 50%;
          width: 50%;
          min-width: 0;
          box-sizing: border-box;
          border-color: #000;
          border-radius: 0;
        }

        .mm-cart-checkout {
          width: calc(100% + 48px);
          margin-left: -24px;
          box-sizing: border-box;
          border-color: #000;
        }
      }
    `;

    document.head.appendChild(style);
  }

  /* =========================================
     ESTRUCTURA DEL CARRITO
  ========================================= */

  function createCart() {
    if (document.getElementById("mm-cart-drawer")) return;

    const overlay = document.createElement("div");
    overlay.className = "mm-cart-overlay";
    overlay.id = "mm-cart-overlay";

    const drawer = document.createElement("aside");
    drawer.className = "mm-cart-drawer";
    drawer.id = "mm-cart-drawer";
    drawer.setAttribute("aria-label", "Carrito de compras");

    drawer.innerHTML = `
      <div class="mm-cart-header">
        <h2>tu carrito (<span id="mm-cart-total-count">0</span>)</h2>
        <button class="mm-cart-close" type="button" aria-label="Cerrar carrito">×</button>
      </div>

      <div class="mm-cart-items" id="mm-cart-items"></div>

      <div class="mm-cart-footer">

        <div class="mm-cart-coupon" id="mm-cart-coupon">
          <label class="mm-cart-coupon-label" for="mm-cart-coupon-input">
            ¿tenés un código de descuento?
          </label>

          <div class="mm-cart-coupon-row">
            <input
              class="mm-cart-coupon-input"
              id="mm-cart-coupon-input"
              type="text"
              placeholder="código"
              autocomplete="off"
            >
            <button
              class="mm-cart-coupon-button"
              id="mm-cart-coupon-button"
              type="button"
            >aplicar</button>
          </div>

          <p
            class="mm-cart-coupon-message"
            id="mm-cart-coupon-message"
            aria-live="polite"
          ></p>
        </div>

        <div class="mm-cart-coupon-applied" id="mm-cart-coupon-applied" hidden>
          <span id="mm-cart-coupon-applied-name"></span>
          <button
            class="mm-cart-coupon-remove"
            id="mm-cart-coupon-remove"
            type="button"
          >quitar</button>
        </div>

        <div class="mm-cart-summary-row">
          <span>subtotal</span>
          <strong id="mm-cart-subtotal">$ 0</strong>
        </div>

        <div class="mm-cart-summary-row discount" id="mm-cart-discount-row" hidden>
          <span>descuento</span>
          <strong id="mm-cart-discount">− $ 0</strong>
        </div>

        <div class="mm-cart-subtotal">
          <span>total</span>
          <strong id="mm-cart-total">$ 0</strong>
        </div>

        <p class="mm-cart-note">
          los costos de envío se calcularán al continuar con la compra.
        </p>

        <button
          class="mm-cart-checkout"
          id="mm-cart-checkout"
          type="button"
          disabled
        >continuar al pago</button>
      </div>
    `;

    document.body.append(overlay, drawer);

    overlay.addEventListener("click", closeCart);

    drawer.querySelector(".mm-cart-close")
      .addEventListener("click", closeCart);

    document.addEventListener("keydown", event => {
      if (event.key === "Escape") closeCart();
    });

    drawer.querySelector("#mm-cart-items")
      .addEventListener("click", handleCartAction);

    drawer.querySelector("#mm-cart-coupon-button")
      .addEventListener("click", applyCoupon);

    drawer.querySelector("#mm-cart-coupon-input")
      .addEventListener("keydown", event => {
        if (event.key === "Enter") {
          event.preventDefault();
          applyCoupon();
        }
      });

    drawer.querySelector("#mm-cart-coupon-remove")
      .addEventListener("click", removeCoupon);

    drawer.querySelector("#mm-cart-checkout")
      .addEventListener("click", goToCheckout);
  }

  /* =========================================
     CONTINUAR AL CHECKOUT
  ========================================= */

  function goToCheckout() {
    if (!cart.length) return;

    localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));

    if (appliedCoupon?.code) {
      saveCouponCode(appliedCoupon.code);
    }

    window.location.href = CHECKOUT_URL;
  }

  /* =========================================
     ABRIR Y CERRAR
  ========================================= */

  function openCart() {
    createCart();

    document.getElementById("mm-cart-overlay").classList.add("is-open");
    document.getElementById("mm-cart-drawer").classList.add("is-open");

    document.body.style.overflow = "hidden";
    renderCart();
  }

  function closeCart() {
    const overlay = document.getElementById("mm-cart-overlay");
    const drawer = document.getElementById("mm-cart-drawer");

    if (!overlay || !drawer) return;

    overlay.classList.remove("is-open");
    drawer.classList.remove("is-open");

    document.body.style.overflow = "";
  }

  /* =========================================
     CONTADOR DEL CARRITO
  ========================================= */

  function updateCartCount() {
    document.querySelectorAll(".cart-icon").forEach(icon => {
      let badge = icon.querySelector(".mm-cart-count");

      if (!badge) {
        badge = document.createElement("span");
        badge.className = "mm-cart-count";
        icon.appendChild(badge);
      }

      const count = getCartCount();

      badge.textContent = count;
      badge.hidden = count === 0;
    });

    const total = document.getElementById("mm-cart-total-count");

    if (total) total.textContent = getCartCount();
  }

  /* =========================================
     AGREGAR PRODUCTOS
  ========================================= */

  function add(product, variant = null, quantity = 1) {
    if (!product || !product.id) {
      alert("No se pudo agregar este producto.");
      return false;
    }

    const selectedVariant = variant || null;
    const variantId = selectedVariant
      ? selectedVariant.id || selectedVariant.size
      : null;

    const stock = selectedVariant
      ? (Number(selectedVariant.unlimited_stock) === 1 ? null : Number(selectedVariant.stock))
      : Number(product.stock);

    const hasStockLimit = selectedVariant
      ? Number(selectedVariant.unlimited_stock) !== 1
      : Number.isFinite(stock) && product.stock !== undefined;

    const key = getItemKey(product.id, variantId);

    const existing = cart.find(item => item.key === key);
    const currentQuantity = existing ? existing.quantity : 0;
    const newQuantity = currentQuantity + quantity;

    if (hasStockLimit && newQuantity > stock) {
      alert("No hay suficiente stock disponible.");
      return false;
    }

    if (existing) {
      existing.quantity = newQuantity;
    } else {
      cart.push({
        key,
        product_id: product.id,
        name: product.name,
        slug: product.slug || "",
        price: Number(product.price) || 0,
        image: product.image || "",
        variant_id: variantId,
        variant_name: selectedVariant
          ? selectedVariant.size || "único"
          : "",
        stock: hasStockLimit ? stock : null,
        quantity
      });
    }

    invalidateCoupon();
    saveCart();
    renderCart();
    openCart();

    return true;
  }

  /* =========================================
     MODIFICAR CANTIDADES
  ========================================= */

  function handleCartAction(event) {
    const button = event.target.closest("[data-cart-action]");
    if (!button) return;

    const key = button.dataset.key;
    const action = button.dataset.cartAction;

    const item = cart.find(product => product.key === key);
    if (!item) return;

    if (action === "remove") {
      cart = cart.filter(product => product.key !== key);
    }

    if (action === "increase") {
      if (item.stock !== null && item.quantity >= item.stock) {
        alert("No hay más unidades disponibles.");
        return;
      }

      item.quantity++;
    }

    if (action === "decrease") {
      item.quantity--;

      if (item.quantity <= 0) {
        cart = cart.filter(product => product.key !== key);
      }
    }

    invalidateCoupon();
    saveCart();
    renderCart();
  }

  /* =========================================
     APLICAR CUPÓN
  ========================================= */

  async function applyCoupon() {
    if (couponLoading) return;

    if (!cart.length) {
      showCouponMessage("Agregá productos antes de aplicar un cupón.", "error");
      return;
    }

    const input = document.getElementById("mm-cart-coupon-input");
    const button = document.getElementById("mm-cart-coupon-button");

    const code = input.value.trim().toUpperCase();

    if (!code) {
      showCouponMessage("Ingresá un código de descuento.", "error");
      return;
    }

    couponLoading = true;
    button.disabled = true;
    button.textContent = "validando...";

    showCouponMessage("", "");

    try {
      const response = await fetch(`${API_URL}/discounts/validate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          code,
          items: cart.map(item => ({
            product_id: item.product_id,
            quantity: item.quantity
          }))
        })
      });

      const data = await response.json();

      if (!response.ok || !data.valido) {
        throw new Error(
          data.message ||
          data.error ||
          "El código no es válido o no se puede aplicar a esta compra."
        );
      }

      appliedCoupon = {
        code: data.code || code,
        discount_amount: Number(data.discount_amount) || 0,
        total: Number(data.total) || 0
      };

      saveCouponCode(appliedCoupon.code);

      input.value = "";
      showCouponMessage(
        `¡Cupón ${appliedCoupon.code} aplicado correctamente!`,
        "success"
      );

      renderCart();

    } catch (error) {
      appliedCoupon = null;
      saveCouponCode("");
      showCouponMessage(error.message, "error");

    } finally {
      couponLoading = false;
      button.disabled = false;
      button.textContent = "aplicar";
    }
  }

  function showCouponMessage(message, type) {
    const element = document.getElementById("mm-cart-coupon-message");
    if (!element) return;

    element.textContent = message;
    element.className = "mm-cart-coupon-message";

    if (type) element.classList.add(type);
  }

  /* =========================================
     QUITAR CUPÓN
  ========================================= */

  function removeCoupon() {
    appliedCoupon = null;
    saveCouponCode("");

    const input = document.getElementById("mm-cart-coupon-input");

    if (input) input.value = "";

    showCouponMessage("Cupón eliminado.", "");
    renderCart();
  }

  /* =========================================
     MOSTRAR PRODUCTOS
  ========================================= */

  function renderCart() {
    const container = document.getElementById("mm-cart-items");
    if (!container) return;

    container.replaceChildren();

    const totalCount = document.getElementById("mm-cart-total-count");
    const subtotal = document.getElementById("mm-cart-subtotal");
    const total = document.getElementById("mm-cart-total");
    const discountRow = document.getElementById("mm-cart-discount-row");
    const discountElement = document.getElementById("mm-cart-discount");
    const couponForm = document.getElementById("mm-cart-coupon");
    const couponApplied = document.getElementById("mm-cart-coupon-applied");
    const couponAppliedName = document.getElementById("mm-cart-coupon-applied-name");
    const checkoutButton = document.getElementById("mm-cart-checkout");

    totalCount.textContent = getCartCount();
    subtotal.textContent = formatPrice(getSubtotal());
    total.textContent = formatPrice(getTotal());

    discountRow.hidden = !appliedCoupon;
    discountElement.textContent = "− " + formatPrice(getDiscount());

    couponForm.hidden = Boolean(appliedCoupon);
    couponApplied.hidden = !appliedCoupon;

    checkoutButton.disabled = cart.length === 0;

    if (appliedCoupon) {
      couponAppliedName.textContent =
        `cupón ${appliedCoupon.code} aplicado`;
    }

    if (!cart.length) {
      const empty = document.createElement("p");
      empty.className = "mm-cart-empty";
      empty.textContent = "tu carrito está vacío";
      container.appendChild(empty);
      return;
    }

    cart.forEach(item => {
      const article = document.createElement("article");
      article.className = "mm-cart-item";

      const image = document.createElement("img");
      image.src = item.image || "";
      image.alt = item.name;
      image.loading = "lazy";

      const info = document.createElement("div");
      info.className = "mm-cart-item-info";

      const name = document.createElement("span");
      name.className = "mm-cart-item-name";
      name.textContent = item.name;

      const size = document.createElement("span");
      size.className = "mm-cart-item-size";
      size.textContent = item.variant_name
        ? "talle: " + item.variant_name
        : "";

      const price = document.createElement("span");
      price.className = "mm-cart-item-price";
      price.textContent = formatPrice(item.price);

      const actions = document.createElement("div");
      actions.className = "mm-cart-item-actions";

      const quantity = document.createElement("div");
      quantity.className = "mm-cart-quantity";

      quantity.innerHTML = `
        <button type="button" data-cart-action="decrease" data-key="${escapeHTML(item.key)}">−</button>
        <span>${item.quantity}</span>
        <button type="button" data-cart-action="increase" data-key="${escapeHTML(item.key)}">+</button>
      `;

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "mm-cart-remove";
      remove.textContent = "eliminar";
      remove.dataset.cartAction = "remove";
      remove.dataset.key = item.key;

      actions.append(quantity, remove);
      info.append(name, size, price, actions);
      article.append(image, info);

      container.appendChild(article);
    });
  }

  /* =========================================
     CONECTAR ÍCONOS
  ========================================= */

  function connectCartIcons() {
    document.querySelectorAll(".cart-icon").forEach(icon => {
      icon.setAttribute("href", "#carrito");

      icon.addEventListener("click", event => {
        event.preventDefault();
        openCart();
      });
    });
  }

  /* =========================================
     INICIALIZACIÓN
  ========================================= */

  function init() {
    injectStyles();
    createCart();
    connectCartIcons();
    updateCartCount();
    renderCart();
  }

  window.MM_CART = {
    add,
    open: openCart,
    close: closeCart,
    getItems: () => [...cart],
    getSubtotal,
    getCount: getCartCount,
    getCouponCode: () => localStorage.getItem(COUPON_STORAGE_KEY) || ""
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

})();
