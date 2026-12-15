
/* =========================================
   MORÓN MADRID — CHECKOUT
========================================= */

(function () {
  "use strict";

  /* =========================================
     CONFIGURACIÓN
  ========================================= */

  const API_URL = "https://moron-madrid-epick-test.moronmadrid.workers.dev";
  const CART_KEY = "mm_cart";
  const COUPON_KEY = "mm_cart_coupon";
  const CURRENCY = "es-AR";
  const TRANSFER_EMAIL = "hola@moronmadrid.com";

  let cart = [];
  let coupon = null;
  let subtotal = 0;
  let submitting = false;
  let paymentSettings = null;
  let epickQuote = null;
  let epickQuotePostalCode = "";
  let epickQuoteError = "";
  let epickQuoteTimer = null;
  let epickQuoteRequest = 0;

  /* =========================================
     UTILIDADES
  ========================================= */

  function formatPrice(value) {
    return "$ " + Number(value || 0).toLocaleString(CURRENCY);
  }

  function getElement(id) {
    return document.getElementById(id);
  }

  function setRowVisibility(element, visible) {
    if (!element) return;

    element.hidden = !visible;

    if (visible) {
      element.style.removeProperty("display");
    } else {
      element.style.setProperty("display", "none", "important");
    }
  }

  function showMessage(message, type = "") {
    const element = getElement("checkout-message");
    if (!element) return;

    element.textContent = message;
    element.style.color =
      type === "error" ? "#b3261e" :
      type === "success" ? "#287a3d" :
      "#555";
  }

  function loadCart() {
    try {
      const saved = JSON.parse(localStorage.getItem(CART_KEY));
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  }

  async function readResponse(response) {
    try {
      return await response.json();
    } catch {
      return {};
    }
  }

  function getCouponDiscount() {
    return coupon
      ? Math.max(0, Number(coupon.discount_amount) || 0)
      : 0;
  }

  function getTransferDiscount() {
    if (
      !paymentSettings ||
      Number(paymentSettings.transfer_enabled) !== 1
    ) {
      return 0;
    }

    const remaining = Math.max(
      0,
      subtotal - getCouponDiscount()
    );

    return Math.floor(
      remaining * Number(paymentSettings.transfer_percent) / 100
    );
  }

  function getSelectedPaymentMethod() {
    return document.querySelector(
      'input[name="payment_method"]:checked'
    )?.value;
  }

  function getEstimatedTransferTotal() {
    return Math.max(
      0,
      subtotal - getCouponDiscount() - getTransferDiscount() + getActiveEpickShippingCost()
    );
  }

  const TEST_MODE = API_URL.includes("moron-madrid-epick-test");

  function getSelectedShippingMethod() {
    return document.querySelector(
      'input[name="shipping_method"]:checked'
    )?.value || null;
  }

  function parseShippingAddress() {
    const address = String(getElement("shipping_address")?.value || "").trim();
    const match = address.match(/^(.+?)\s+(\d+[A-Za-z]?(?:\s.*)?)$/);
    const location = String(getElement("shipping_note")?.value || "");
    const parts = location.split(",").map(value => value.trim()).filter(Boolean);
    return {
      street: match ? match[1].trim() : "",
      number: match ? match[2].trim() : "",
      city: parts.length >= 2 ? parts.slice(0, -1).join(", ") : "",
      province: parts.length >= 2 ? parts[parts.length - 1] : "",
      extra: ""
    };
  }

  function getActiveEpickShippingCost() {
    const postalCode = String(getElement("postal_code")?.value || "").trim();
    return getSelectedShippingMethod() === "epick" &&
      epickQuote &&
      epickQuotePostalCode === postalCode &&
      epickQuote.available === true
        ? Number(epickQuote.price) || 0
        : 0;
  }

  function updateEpickQuoteMessage(message, type = "") {
    const element = getElement("epick-quote-message");
    if (!element) return;
    element.textContent = message;
    element.style.color = type === "error" ? "#b3261e" : "#555";
    element.hidden = !message;
  }

  function shippingDetailsComplete() {
    const recipient = parseShippingAddress();
    return [
      "customer_name",
      "email",
      "phone",
      "postal_code"
    ].every(id => String(getElement(id)?.value || "").trim()) &&
      Boolean(recipient.street && recipient.number && recipient.city && recipient.province);
  }

  function renderShippingOptions(options = []) {
    const container = getElement("shipping-options");
    if (!container) return;
    container.replaceChildren();

    const epick = options.find(option => option.id === "epick");
    const correo = options.find(option => option.id === "correo_argentino");

    if (epick && epick.available === true && Number.isFinite(Number(epick.price))) {
      const label = document.createElement("label");
      label.className = "checkout-option";

      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "shipping_method";
      radio.value = "epick";

      const details = document.createElement("span");
      const title = document.createElement("strong");
      title.textContent = "e-pick · " + formatPrice(epick.price);
      const description = document.createElement("small");
      description.textContent = (epick.eta ? "entrega estimada: " + epick.eta + ". " : "") +
        "el costo se suma al total de la compra.";
      details.append(title, description);
      label.append(radio, details);
      container.appendChild(label);
    } else if (epick) {
      const unavailable = document.createElement("div");
      unavailable.className = "checkout-option disabled";
      const details = document.createElement("span");
      const title = document.createElement("strong");
      title.textContent = "e-pick";
      const description = document.createElement("small");
      description.textContent = epick.message || "sin tarifa disponible para este código postal.";
      details.append(title, description);
      unavailable.appendChild(details);
      container.appendChild(unavailable);
    }

    if (correo && correo.available !== true) {
      const unavailable = document.createElement("div");
      unavailable.className = "checkout-option disabled";
      const details = document.createElement("span");
      const title = document.createElement("strong");
      title.textContent = "correo argentino";
      const description = document.createElement("small");
      description.textContent = correo.message || "cotización automática todavía no disponible.";
      details.append(title, description);
      unavailable.appendChild(details);
      container.appendChild(unavailable);
    } else if (correo && correo.available === true && Number.isFinite(Number(correo.price))) {
      const label = document.createElement("label");
      label.className = "checkout-option";
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "shipping_method";
      radio.value = "correo_argentino";
      const details = document.createElement("span");
      const title = document.createElement("strong");
      title.textContent = "correo argentino · " + formatPrice(correo.price);
      const description = document.createElement("small");
      description.textContent = correo.eta ? "entrega estimada: " + correo.eta : "el costo se suma al total de la compra.";
      details.append(title, description);
      label.append(radio, details);
      container.appendChild(label);
    }

    const coordinateLabel = document.createElement("label");
    coordinateLabel.className = "checkout-option";
    const coordinateRadio = document.createElement("input");
    coordinateRadio.type = "radio";
    coordinateRadio.name = "shipping_method";
    coordinateRadio.value = "coordinar";
    const coordinateDetails = document.createElement("span");
    const coordinateTitle = document.createElement("strong");
    coordinateTitle.textContent = "envío a coordinar";
    const coordinateDescription = document.createElement("small");
    coordinateDescription.textContent = "coordinaremos el envío después de confirmar la compra. El costo se abona por separado.";
    coordinateDetails.append(coordinateTitle, coordinateDescription);
    coordinateLabel.append(coordinateRadio, coordinateDetails);
    container.appendChild(coordinateLabel);
  }

  async function requestEpickQuote() {
    const requestId = ++epickQuoteRequest;
    const postalCode = String(getElement("postal_code")?.value || "").trim();
    epickQuote = null;
    epickQuotePostalCode = "";
    epickQuoteError = "";
    renderShippingOptions([]);
    renderSummary();

    if (!shippingDetailsComplete()) {
      updateEpickQuoteMessage("Completá nombre, email, teléfono, dirección, código postal y localidad/provincia para consultar las tarifas.");
      return;
    }

    if (!/^\d{4}$/.test(postalCode)) {
      updateEpickQuoteMessage("Ingresá un código postal argentino de 4 dígitos para consultar las tarifas.", "error");
      return;
    }

    updateEpickQuoteMessage("consultando opciones de envío…");

    const declaredValue = Math.max(0, subtotal - getCouponDiscount());
    try {
      const response = await fetch(
        `${API_URL}/shipping/options?postal_code=${encodeURIComponent(postalCode)}&value=${encodeURIComponent(declaredValue)}`,
        { method: "GET", cache: "no-store" }
      );
      const data = await readResponse(response);
      if (requestId !== epickQuoteRequest) return;
      if (!response.ok) throw new Error(data.error || "No se pudieron consultar las tarifas.");

      const options = Array.isArray(data.options) ? data.options : [];
      if (!options.length) throw new Error("No hay opciones de envío disponibles para ese código postal.");

      epickQuote = options.find(item =>
        item.id === "epick" &&
        item.available === true &&
        Number.isFinite(Number(item.price))
      ) || null;
      epickQuotePostalCode = epickQuote ? postalCode : "";
      renderShippingOptions(options);
      updateEpickQuoteMessage("Estas son las opciones disponibles para tu dirección. Elegí una para actualizar el total.");
    } catch (error) {
      if (requestId !== epickQuoteRequest) return;
      epickQuoteError = error.message;
      updateEpickQuoteMessage(error.message, "error");
      renderShippingOptions([]);
    }

    renderSummary();
  }

  function scheduleEpickQuote() {
    clearTimeout(epickQuoteTimer);
    epickQuoteTimer = setTimeout(requestEpickQuote, 500);
  }

  /* =========================================
     NÚMERO VISIBLE DEL PEDIDO
  ========================================= */

  function getVisibleOrderNumber(order) {
    if (
      order.order_number !== undefined &&
      order.order_number !== null
    ) {
      return "#" + Number(order.order_number);
    }

    return "#" + String(order.order_id || "");
  }

  /* =========================================
     CONFIGURACIÓN PÚBLICA DE PAGOS
  ========================================= */

  async function loadPaymentSettings() {
    const response = await fetch(
      `${API_URL}/payment-settings`,
      {
        method: "GET",
        cache: "no-store"
      }
    );

    const data = await readResponse(response);

    if (!response.ok || !data.settings) {
      throw new Error("No se pudo cargar la configuración de pagos.");
    }

    paymentSettings = {
      transfer_enabled: Number(data.settings.transfer_enabled),
      transfer_percent: Number(data.settings.transfer_percent),
      transfer_alias: String(data.settings.transfer_alias || "").trim(),
      transfer_holder: String(data.settings.transfer_holder || "").trim()
    };
  }

  /* =========================================
     RESUMEN DEL PEDIDO
  ========================================= */

  function renderProducts() {
    const container = getElement("checkout-products");

    if (!container) return;

    container.replaceChildren();

    cart.forEach(item => {
      const product = document.createElement("div");
      product.className = "checkout-product";

      const image = document.createElement("img");
      image.src = item.image || "";
      image.alt = item.name || "Producto";
      image.loading = "lazy";

      const info = document.createElement("div");
      info.className = "checkout-product-name";

      const name = document.createElement("strong");
      name.textContent = item.name || "Producto";

      const details = document.createElement("span");
      details.textContent =
        `${item.quantity} × ${formatPrice(item.price)}` +
        (item.variant_name ? ` · talle ${item.variant_name}` : "");

      const price = document.createElement("strong");
      price.textContent = formatPrice(
        Number(item.price) * Number(item.quantity)
      );

      info.append(name, details);
      product.append(image, info, price);
      container.appendChild(product);
    });

    subtotal = cart.reduce(
      (total, item) =>
        total + Number(item.price) * Number(item.quantity),
      0
    );

    getElement("checkout-subtotal").textContent =
      formatPrice(subtotal);

    renderSummary();
  }

  function renderCoupon() {
    renderSummary();
  }

  function renderSummary() {
    const couponRow = getElement("checkout-coupon-row");
    const couponAmount = getElement("checkout-coupon-discount");

    const transferRow = getElement("checkout-transfer-row");
    const transferAmount = getElement("checkout-transfer-discount");

    const totalElement = getElement("checkout-total");
    const shippingRow = getElement("checkout-shipping-row");
    const shippingAmount = getElement("checkout-shipping-cost");

    const method = getSelectedPaymentMethod();
    const selectedShippingMethod = getSelectedShippingMethod();
    const isTransfer = method === "transferencia";

    const couponDiscount = getCouponDiscount();

    const transferDiscount = isTransfer
      ? getTransferDiscount()
      : 0;

    /* DESCUENTO POR CUPÓN */

    if (couponRow && couponAmount) {
      setRowVisibility(couponRow, couponDiscount > 0);

      couponAmount.textContent =
        "− " + formatPrice(couponDiscount);
    }

    /* DESCUENTO POR TRANSFERENCIA */

    if (transferRow && transferAmount) {
      const showTransferDiscount =
        isTransfer &&
        paymentSettings &&
        Number(paymentSettings.transfer_enabled) === 1 &&
        transferDiscount > 0;

      setRowVisibility(transferRow, showTransferDiscount);

      transferAmount.textContent =
        "− " + formatPrice(transferDiscount);
    }

    /* ENVÍO E-PICK */
    const activeShippingCost = getActiveEpickShippingCost();
    if (shippingRow && shippingAmount) {
      const currentPostalCode = String(getElement("postal_code")?.value || "").trim();
      const showShipping = selectedShippingMethod === "epick" && Boolean(epickQuote && epickQuotePostalCode === currentPostalCode);
      setRowVisibility(shippingRow, showShipping);
      shippingAmount.textContent = formatPrice(activeShippingCost);
    }

    /* TOTAL */
    if (totalElement) {
      totalElement.textContent = formatPrice(
        Math.max(
          0,
          subtotal - couponDiscount - transferDiscount + activeShippingCost
        )
      );
    }

    /* NOTA DE TRANSFERENCIA */

    const transferNote = getElement("checkout-transfer-note");

    if (transferNote) {
      setRowVisibility(transferNote, isTransfer);

      if (isTransfer && paymentSettings) {
        transferNote.textContent =
          "el total incluye el descuento por transferencia.";
      }
    }
  }

  /* =========================================
     VALIDAR CUPÓN
  ========================================= */

  async function validateCoupon() {
    const code = localStorage.getItem(COUPON_KEY);

    if (!code) {
      coupon = null;
      renderSummary();
      return;
    }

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
            quantity: Number(item.quantity)
          }))
        })
      });

      const data = await readResponse(response);

      if (!response.ok || !data.valido) {
        localStorage.removeItem(COUPON_KEY);
        coupon = null;

        showMessage(
          "El cupón ya no está disponible y no se aplicará a esta compra.",
          "error"
        );

        renderSummary();
        return;
      }

      coupon = {
        code: data.code || code,
        discount_amount: Number(data.discount_amount) || 0
      };

      renderCoupon();

    } catch (error) {
      coupon = null;

      showMessage(
        "No se pudo verificar el cupón. Podés continuar sin él.",
        "error"
      );

      renderSummary();
    }
  }

  /* =========================================
     ACTUALIZAR MÉTODO DE PAGO
  ========================================= */

  function updatePaymentDisplay() {
    renderSummary();
  }

  /* =========================================
     HABILITAR / DESHABILITAR TRANSFERENCIA
  ========================================= */

  function configureTransferPayment() {
    const transferInput = document.querySelector(
      'input[name="payment_method"][value="transferencia"]'
    );

    if (!transferInput) return;

    const transferLabel = transferInput.closest("label");

    const available =
      paymentSettings &&
      Number(paymentSettings.transfer_enabled) === 1;

    transferInput.disabled = !available;

    if (transferLabel) {
      transferLabel.hidden = !available;
    }

    if (!available && transferInput.checked) {
      const alternative = document.querySelector(
        'input[name="payment_method"]:not([value="transferencia"]):not(:disabled)'
      );

      if (alternative) {
        alternative.checked = true;
      }
    }
  }

  /* =========================================
     HABILITAR UALÁ BIS
  ========================================= */

  function disableUnavailablePayments() {
    const ualaInput = document.querySelector(
      'input[name="payment_method"][value="uala"]'
    );

    if (!ualaInput) return;

    ualaInput.disabled = false;

    const ualaLabel = ualaInput.closest("label");

    if (ualaLabel) {
      ualaLabel.style.opacity = "1";
      ualaLabel.style.cursor = "pointer";
      ualaLabel.title = "";
    }
  }

  /* =========================================
     DATOS DEL PEDIDO
  ========================================= */

  function getCheckoutData() {
    const form = getElement("checkout-form");
    const formData = new FormData(form);

    const shippingMethod = formData.get("shipping_method");
    const paymentMethod = formData.get("payment_method");

    return {
      customer_name: String(
        formData.get("customer_name") || ""
      ).trim(),

      email: String(
        formData.get("email") || ""
      ).trim(),

      phone: String(
        formData.get("phone") || ""
      ).trim(),

      customer_dni: String(
        formData.get("customer_dni") || ""
      ).trim(),

      shipping_address: String(
        formData.get("shipping_address") || ""
      ).trim(),

      postal_code: String(
        formData.get("postal_code") || ""
      ).trim(),

      shipping_method: shippingMethod,

      shipping_note: String(
        formData.get("shipping_note") || ""
      ).trim(),

      ...(() => {
        const recipient = parseShippingAddress();
        return {
          shipping_street: recipient.street,
          shipping_number: recipient.number,
          shipping_city: recipient.city,
          shipping_province: recipient.province,
          shipping_extra: recipient.extra
        };
      })(),

      payment_method: paymentMethod,

      items: cart.map(item => ({
        product_id: item.product_id,
        variant_id: item.variant_id || null,
        name: String(item.name || "Producto de prueba"),
        price: Number(item.price),
        quantity: Number(item.quantity)
      })),

      discount_code: coupon?.code || null
    };
  }

  /* =========================================
     CREAR PEDIDO
  ========================================= */

  async function createOrder(orderData) {
    const response = await fetch(`${API_URL}/checkout/test-create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(orderData)
    });

    const data = await readResponse(response);

    if (!response.ok || !data.order_id) {
      throw new Error(
        data.message ||
        data.error ||
        "No se pudo crear el pedido. Revisá los datos e intentá nuevamente."
      );
    }

    return data;
  }

  /* =========================================
     MOSTRAR TOTAL CONFIRMADO POR EL SERVIDOR
  ========================================= */

  function renderServerTotal(order) {
    if (order.total === undefined || order.total === null) {
      return;
    }

    const totalElement = getElement("checkout-total");

    if (totalElement) {
      totalElement.textContent = formatPrice(order.total);
    }

    if (order.shipping_cost !== undefined) {
      const shippingRow = getElement("checkout-shipping-row");
      const shippingAmount = getElement("checkout-shipping-cost");
      const isEpick = order.shipping_method === "epick";
      if (shippingRow && shippingAmount) {
        setRowVisibility(shippingRow, isEpick);
        shippingAmount.textContent = formatPrice(order.shipping_cost);
      }
    }

    if (order.transfer_discount !== undefined) {
      const transferRow = getElement("checkout-transfer-row");
      const transferAmount = getElement("checkout-transfer-discount");

      if (transferRow && transferAmount) {
        const isTransfer = order.payment_method === "transferencia";
        const discount = Number(order.transfer_discount) || 0;

        setRowVisibility(
          transferRow,
          isTransfer && discount > 0
        );

        transferAmount.textContent =
          "− " + formatPrice(discount);
      }
    }
  }

  /* =========================================
     MODAL DE TRANSFERENCIA
  ========================================= */

  function openTransferModal() {
    const modal = getElement("checkout-transfer-modal");

    const alias = paymentSettings?.transfer_alias || "";
    const holder = paymentSettings?.transfer_holder || "";

    getElement("transfer-modal-alias").textContent =
      TEST_MODE ? "simulación — no transferir" : (alias || "No configurado");

    getElement("transfer-modal-holder").textContent =
      TEST_MODE ? "confirmación manual en administración" : (holder || "No configurado");

    getElement("transfer-modal-total").textContent =
      formatPrice(getEstimatedTransferTotal());

    getElement("transfer-modal-error").textContent = "";

    const warning = getElement("transfer-modal-warning");
    const confirmButton = getElement("confirm-transfer-order");

    const bankDataComplete = TEST_MODE || Boolean(alias && holder);

    warning.hidden = bankDataComplete;

    if (!bankDataComplete) {
      warning.textContent =
        "Los datos bancarios todavía no están completos. Contactanos antes de realizar la transferencia.";
    } else if (TEST_MODE) {
      warning.hidden = false;
      warning.textContent =
        "Esta es una simulación. No realices ninguna transferencia; el pedido quedará pendiente para confirmarlo manualmente en administración.";
    }

    confirmButton.disabled = !bankDataComplete;

    getElement("transfer-modal-details").hidden = false;
    getElement("transfer-modal-success").hidden = true;

    modal.hidden = false;
    document.body.style.overflow = "hidden";

    getElement("transfer-modal-close").focus();
  }

  function closeTransferModal() {
    const modal = getElement("checkout-transfer-modal");

    if (submitting) return;

    modal.hidden = true;
    document.body.style.overflow = "";
  }

  async function copyTransferAlias() {
    const alias = paymentSettings?.transfer_alias || "";

    if (!alias) return;

    const button = getElement("transfer-copy-alias");

    try {
      await navigator.clipboard.writeText(alias);
      button.textContent = "¡alias copiado!";

      setTimeout(() => {
        button.textContent = "copiar alias";
      }, 2000);

    } catch (error) {
      const temporaryInput = document.createElement("textarea");
      temporaryInput.value = alias;
      temporaryInput.style.position = "fixed";
      temporaryInput.style.opacity = "0";

      document.body.appendChild(temporaryInput);
      temporaryInput.select();

      try {
        document.execCommand("copy");
        button.textContent = "¡alias copiado!";
      } catch {
        button.textContent = "no se pudo copiar";
      }

      temporaryInput.remove();

      setTimeout(() => {
        button.textContent = "copiar alias";
      }, 2000);
    }
  }

  /* =========================================
     EMAIL CON DATOS DEL PEDIDO — GMAIL
  ========================================= */

  function buildTransferEmail(order) {
    const visibleNumber = getVisibleOrderNumber(order);
    const total = formatPrice(order.total);

    const subject =
      `Comprobante de transferencia — Pedido ${visibleNumber}`;

    const body = [
      "Hola Morón Madrid,",
      "",
      "Adjunto el comprobante de transferencia de mi compra.",
      "",
      `Número de pedido: ${visibleNumber}`,
      `Importe transferido: ${total}`,
      "",
      "Nombre: " +
        String(getElement("customer_name").value || "").trim(),
      "",
      "Muchas gracias."
    ].join("\n");

    return (
      "https://mail.google.com/mail/?view=cm&fs=1" +
      `&to=${encodeURIComponent(TRANSFER_EMAIL)}` +
      `&su=${encodeURIComponent(subject)}` +
      `&body=${encodeURIComponent(body)}`
    );
  }

  /* =========================================
     MOSTRAR PEDIDO REGISTRADO
  ========================================= */

  function showTransferSuccess(order) {
    const visibleNumber = getVisibleOrderNumber(order);

    getElement("transfer-modal-details").hidden = true;
    getElement("transfer-modal-success").hidden = false;

    getElement("transfer-success-order-id").textContent =
      "pedido " + visibleNumber;

    getElement("transfer-success-total").textContent =
      formatPrice(order.total);

    if (TEST_MODE) {
      const description = getElement("transfer-modal-success").querySelector(".checkout-modal-description");
      if (description) description.textContent =
        "Pedido de prueba registrado. No realices ninguna transferencia; confirmá el pago manualmente desde el panel de pedidos de prueba.";
      getElement("transfer-modal-success").querySelector(".checkout-email-note").hidden = true;
      getElement("transfer-email-link").hidden = true;
    } else {
      getElement("transfer-email-link").href =
        buildTransferEmail(order);
    }

    getElement("transfer-modal-close").hidden = true;

    const button = getElement("checkout-submit");

    button.disabled = true;
    button.textContent = "pedido registrado";

    showMessage(
      `Tu pedido ${visibleNumber} fue registrado correctamente.`,
      "success"
    );
  }

  /* =========================================
     CONFIRMAR PEDIDO POR TRANSFERENCIA
  ========================================= */

  async function confirmTransferOrder() {
    if (submitting) return;

    const button = getElement("confirm-transfer-order");
    const originalText = button.textContent;

    submitting = true;
    button.disabled = true;
    button.textContent = "registrando pedido...";

    getElement("transfer-modal-error").textContent = "";

    try {
      const orderData = getCheckoutData();

      const order = await createOrder(orderData);

      renderServerTotal(order);
      showTransferSuccess(order);

    } catch (error) {
      getElement("transfer-modal-error").textContent =
        error.message;

      button.disabled = false;
      button.textContent = originalText;

      submitting = false;
      return;
    }

    submitting = false;
  }

  /* =========================================
     GENERAR PAGO — MERCADO PAGO / UALÁ BIS
  ========================================= */

  async function createPayment(orderId, method) {
    const endpoints = {
      mercadopago: "/payments/mercadopago/test-create",
      uala: "/payments/uala/test-create"
    };

    const endpoint = endpoints[method];

    if (!endpoint) {
      throw new Error("Método de pago no disponible.");
    }

    const response = await fetch(
      `${API_URL}${endpoint}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          order_id: orderId
        })
      }
    );

    const data = await readResponse(response);

    if (!response.ok) {
      throw new Error(
        data.message ||
        data.error ||
        "No se pudo iniciar el pago. El pedido quedó registrado."
      );
    }

    const checkoutUrl = data.checkout_url;

    if (!checkoutUrl) {
      throw new Error(
        "El pedido se creó, pero no recibimos el enlace de pago."
      );
    }

    return checkoutUrl;
  }

  /* =========================================
     CONFIRMAR COMPRA
  ========================================= */

  async function handleSubmit(event) {
    event.preventDefault();

    if (submitting) return;

    const form = getElement("checkout-form");

    if (!form.reportValidity()) return;

    if (!cart.length) {
      showMessage("Tu carrito está vacío.", "error");
      return;
    }

    const selectedShippingMethod = getSelectedShippingMethod();
    if (!selectedShippingMethod) {
      showMessage("Completá tus datos, consultá las tarifas y elegí una opción de envío.", "error");
      requestEpickQuote();
      return;
    }

    if (selectedShippingMethod === "epick") {
      const postalCode = String(getElement("postal_code").value || "").trim();
      if (!epickQuote || epickQuotePostalCode !== postalCode || epickQuote.available !== true) {
        showMessage("Necesitamos una cotización vigente de E-Pick para ese código postal.", "error");
        requestEpickQuote();
        return;
      }
    }

    const method = getSelectedPaymentMethod();

    if (
      method === "transferencia" &&
      (
        !paymentSettings ||
        Number(paymentSettings.transfer_enabled) !== 1
      )
    ) {
      showMessage(
        "La transferencia bancaria no está disponible en este momento. Elegí otro método de pago.",
        "error"
      );
      return;
    }

    /* LA TRANSFERENCIA ABRE EL MODAL ANTES DE CREAR EL PEDIDO */

    if (method === "transferencia") {
      showMessage("");
      openTransferModal();
      return;
    }

    /* OTROS MÉTODOS DE PAGO */

    const button = getElement("checkout-submit");
    const originalText = button.textContent;

    submitting = true;
    button.disabled = true;
    button.textContent = "procesando...";
    showMessage("");

    try {
      const orderData = getCheckoutData();
      const order = await createOrder(orderData);

      renderServerTotal(order);

      if (
        method === "mercadopago" ||
        method === "uala"
      ) {
        button.textContent =
          method === "uala"
            ? "conectando con ualá bis..."
            : "conectando con mercado pago...";

        const checkoutUrl = await createPayment(
          order.order_id,
          method
        );

        window.location.assign(checkoutUrl);
        return;
      }

      const visibleNumber = getVisibleOrderNumber(order);

      showMessage(
        `Tu pedido ${visibleNumber} fue registrado. ` +
        `Total: ${formatPrice(order.total)}. ` +
        "Nos comunicaremos para coordinar el pago.",
        "success"
      );

      button.textContent = "pedido registrado";

    } catch (error) {
      showMessage(error.message, "error");

      button.disabled = false;
      button.textContent = originalText;
      submitting = false;
    }
  }

  /* =========================================
     INICIALIZACIÓN
  ========================================= */

  async function init() {
    cart = loadCart();

    // Preview aislado: permite probar la cotización sin depender del carrito.
    // Este producto ficticio solo alimenta el resumen y el valor declarado;
    // el botón de compra permanece deshabilitado en checkout.html.
    if (!cart.length) {
      cart = [{
        product_id: "epick-preview-test",
        variant_id: null,
        name: "producto de prueba",
        quantity: 1,
        price: 100000,
        image: ""
      }];
    }

    renderProducts();

    try {
      await loadPaymentSettings();
    } catch (error) {
      paymentSettings = null;

      showMessage(
        "No se pudo cargar la configuración de transferencia. Podés elegir otro método de pago.",
        "error"
      );
    }

    configureTransferPayment();
    await validateCoupon();

    disableUnavailablePayments();

    document.querySelectorAll(
      'input[name="payment_method"]'
    ).forEach(input => {
      input.addEventListener("change", updatePaymentDisplay);
    });

    getElement("shipping-options").addEventListener("change", event => {
      if (event.target.matches('input[name="shipping_method"]')) {
        renderSummary();
      }
    });

    [
      "customer_name",
      "email",
      "phone",
      "shipping_address",
      "postal_code",
      "shipping_note"
    ].forEach(id => {
      getElement(id).addEventListener("input", () => {
        epickQuoteRequest += 1;
        epickQuote = null;
        epickQuotePostalCode = "";
        renderShippingOptions([]);
        renderSummary();
        scheduleEpickQuote();
      });
    });

    getElement("checkout-form")
      .addEventListener("submit", handleSubmit);

    getElement("confirm-transfer-order")
      .addEventListener("click", confirmTransferOrder);

    getElement("transfer-modal-close")
      .addEventListener("click", closeTransferModal);

    getElement("cancel-transfer-order")
      .addEventListener("click", closeTransferModal);

    getElement("transfer-copy-alias")
      .addEventListener("click", copyTransferAlias);

    getElement("close-transfer-success")
      .addEventListener("click", () => {
        getElement("checkout-transfer-modal").hidden = true;
        document.body.style.overflow = "";
      });

    getElement("checkout-transfer-modal")
      .addEventListener("click", event => {
        if (
          event.target.id === "checkout-transfer-modal" &&
          !submitting &&
          getElement("transfer-modal-success").hidden
        ) {
          closeTransferModal();
        }
      });

    document.addEventListener("keydown", event => {
      if (
        event.key === "Escape" &&
        !getElement("checkout-transfer-modal").hidden
      ) {
        closeTransferModal();
      }
    });

    updatePaymentDisplay();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

})();
