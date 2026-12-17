
/* =========================================
   MORÓN MADRID — CHECKOUT
========================================= */

(function () {
  "use strict";

  /* =========================================
     CONFIGURACIÓN
  ========================================= */

  const IS_PREVIEW_HOST = location.hostname.endsWith(".vercel.app");
  const IS_CHECKOUT_TEST = IS_PREVIEW_HOST || new URLSearchParams(location.search).get("epick_test") === "1";
  const API_URL = IS_CHECKOUT_TEST
    ? "https://00b2f5d3-moron-madrid-epick-test.moronmadrid.workers.dev"
    : "https://moron-madrid-api.moronmadrid.workers.dev";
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
  let epickQuoteError = "";
  let epickQuotePostalCode = "";
  let epickQuoteTimer = null;
  let epickQuoteRequest = 0;
  let preferredShippingMethod = "coordinar";
  let installmentsRequestId = 0;
  let installmentsLastRequestedAmount = 0;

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

  function getEstimatedTransferTotal() {
    return Math.max(
      0,
      subtotal - getCouponDiscount() - getTransferDiscount() + getActiveEpickShippingCost()
    );
  }

  function getSelectedPaymentMethod() {
    return document.querySelector('input[name="payment_method"]:checked')?.value;
  }

  function getSelectedShippingMethod() {
    return document.querySelector(
      'input[name="shipping_method"]:checked'
    )?.value || null;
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

  function isPickupSelected() {
    return getSelectedShippingMethod() === "retiro_haedo";
  }

  function methodIsAcordar(method) {
    return method === "acordar";
  }

  function updateShippingFields() {
    const pickup = isPickupSelected();
    [
      "shipping_street", "shipping_number", "shipping_city",
      "shipping_province", "postal_code", "shipping_extra"
    ].forEach(id => {
      const field = getElement(id);
      if (!field) return;
      field.required = !pickup && id !== "shipping_extra";
      const wrapper = field.closest(".checkout-field");
      if (wrapper) wrapper.hidden = pickup;
    });
    const section = getElement("shipping_street")?.closest(".checkout-section");
    if (section) section.hidden = pickup;
  }

  function updateAcordarAvailability() {
    const input = document.querySelector('input[name="payment_method"][value="acordar"]');
    if (!input) return;
    const label = input.closest("label");
    const available = isPickupSelected();
    input.disabled = !available;
    if (label) label.hidden = !available;
    if (!available && input.checked) {
      const alternative = document.querySelector('input[name="payment_method"][value="mercadopago"]');
      if (alternative) alternative.checked = true;
    }
  }

  function shippingDetailsComplete() {
    if (isPickupSelected()) {
      return ["customer_name", "email", "phone"].every(id =>
        String(getElement(id)?.value || "").trim()
      );
    }
    return [
      "customer_name", "email", "phone", "shipping_street",
      "shipping_number", "shipping_city", "shipping_province", "postal_code"
    ].every(id => String(getElement(id)?.value || "").trim());
  }

  function renderShippingOptions(options = []) {
    const container = getElement("shipping-options");
    if (!container) return;
    container.replaceChildren();

    const epick = options.find(option => option.id === "epick");
    const correo = options.find(option => option.id === "correo_argentino");
    if (options.length && preferredShippingMethod === "epick" && (!epick || epick.available !== true)) preferredShippingMethod = "coordinar";

    if (epick && epick.available === true && Number.isFinite(Number(epick.price))) {
      const label = document.createElement("label");
      label.className = "checkout-option";

      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "shipping_method";
      radio.value = "epick";
      radio.checked = preferredShippingMethod === "epick";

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

    const pickupLabel = document.createElement("label");
    pickupLabel.className = "checkout-option";
    const pickupRadio = document.createElement("input");
    pickupRadio.type = "radio";
    pickupRadio.name = "shipping_method";
    pickupRadio.value = "retiro_haedo";
    pickupRadio.checked = preferredShippingMethod === "retiro_haedo";
    const pickupDetails = document.createElement("span");
    const pickupTitle = document.createElement("strong");
    pickupTitle.textContent = "retiro en Haedo · sin costo";
    const pickupDescription = document.createElement("small");
    pickupDescription.textContent = "retirá tu compra en Haedo, Buenos Aires. Coordinaremos día y horario.";
    pickupDetails.append(pickupTitle, pickupDescription);
    pickupLabel.append(pickupRadio, pickupDetails);
    container.appendChild(pickupLabel);

    const coordinateLabel = document.createElement("label");
    coordinateLabel.className = "checkout-option";
    const coordinateRadio = document.createElement("input");
    coordinateRadio.type = "radio";
    coordinateRadio.name = "shipping_method";
    coordinateRadio.value = "coordinar";
    coordinateRadio.checked = preferredShippingMethod === "coordinar";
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

    if (isPickupSelected()) {
      updateEpickQuoteMessage("");
      return;
    }

    if (!shippingDetailsComplete()) {
      updateEpickQuoteMessage("Completá nombre, email, teléfono, dirección, código postal y localidad/provincia para consultar las tarifas.");
      return;
    }

    if (!/^\d{4}$/.test(postalCode)) {
      updateEpickQuoteMessage("Ingresá un código postal argentino de 4 dígitos para consultar las tarifas.", "error");
      return;
    }

    updateEpickQuoteMessage("consultando opciones de envío…");

    const declaredValue = Math.max(0, Number(subtotal) - getCouponDiscount());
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

    const transferDescription = getElement("checkout-transfer-payment-description");
    if (transferDescription) {
      const percent = paymentSettings.transfer_percent;
      transferDescription.textContent = percent > 0
        ? `descuento del ${percent}% sobre el importe después del cupón.`
        : "descuento por transferencia sujeto a disponibilidad.";
    }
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

  async function requestCheckoutInstallments() {
    const amount = Math.round(
      Math.max(0, subtotal - getCouponDiscount() + getActiveEpickShippingCost())
    );
    const body = getElement("checkout-mp-installments");
    if (!body || amount < 100 || amount === installmentsLastRequestedAmount) return;

    installmentsLastRequestedAmount = amount;
    const requestId = ++installmentsRequestId;
    body.innerHTML = '<tr><td colspan="3">consultando financiación…</td></tr>';

    try {
      const response = await fetch(
        `${API_URL}/payment-installments?amount=${encodeURIComponent(amount)}`,
        { method: "GET", cache: "no-store" }
      );
      const data = await readResponse(response);
      if (!response.ok) throw new Error(data.error || "No se pudieron consultar las cuotas.");
      if (requestId !== installmentsRequestId) return;

      const apiRows = Array.isArray(data.installments) ? data.installments : [];
      const rows = [
        { installments: 2, installment_amount: amount / 2, total_amount: amount, no_interest: true },
        { installments: 3, installment_amount: amount / 3, total_amount: amount, no_interest: true },
        ...apiRows.filter(item => Number(item.installments) === 6)
      ];
      body.replaceChildren();

      rows.forEach(item => {
        const labels = (item.labels || []).flatMap(label => String(label).split("|"));
        const cft = labels.find(label => /CFT_/i.test(label)) || "CFT: —";
        const tea = labels.find(label => /TEA_/i.test(label)) || "TEA: —";
        const interest = item.no_interest
          ? "sin interés"
          : [cft.replace(/_/g, " "), tea.replace(/_/g, " ")].join(" ");

        const row = document.createElement("tr");
        const installmentsCell = document.createElement("td");
        installmentsCell.textContent = `${item.installments}x ${formatPrice(item.installment_amount)}`;
        const interestCell = document.createElement("td");
        interestCell.textContent = interest;
        const totalCell = document.createElement("td");
        totalCell.textContent = formatPrice(item.total_amount);
        row.append(installmentsCell, interestCell, totalCell);
        body.appendChild(row);
      });

      if (!rows.some(item => Number(item.installments) === 6)) {
        const row = document.createElement("tr");
        row.innerHTML = '<td colspan="3">hasta 6 cuotas con interés, según tarjeta y banco.</td>';
        body.appendChild(row);
      }
    } catch (error) {
      if (requestId !== installmentsRequestId) return;
      body.innerHTML = '<tr><td colspan="3">2 y 3 cuotas sin interés; hasta 6 con interés.</td></tr>';
    }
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

    requestCheckoutInstallments();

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

    if (IS_CHECKOUT_TEST) {
      ualaInput.disabled = true;
      const testLabel = ualaInput.closest("label");
      if (testLabel) { testLabel.hidden = true; }
      return;
    }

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
    const street = String(formData.get("shipping_street") || "").trim();
    const number = String(formData.get("shipping_number") || "").trim();
    const city = String(formData.get("shipping_city") || "").trim();
    const province = String(formData.get("shipping_province") || "").trim();
    const extra = String(formData.get("shipping_extra") || "").trim();

    return {
      customer_name: String(formData.get("customer_name") || "").trim(),
      email: String(formData.get("email") || "").trim(),
      phone: String(formData.get("phone") || "").trim(),
      customer_dni: String(formData.get("customer_dni") || "").trim(),
      shipping_address: [street + " " + number, city, province].filter(Boolean).join(", "),
      shipping_street: street,
      shipping_number: number,
      shipping_city: city,
      shipping_province: province,
      shipping_extra: extra,
      postal_code: String(formData.get("postal_code") || "").trim(),
      shipping_method: shippingMethod,
      shipping_note: extra,
      payment_method: paymentMethod,
      items: cart.map(item => ({
        product_id: item.product_id,
        variant_id: item.variant_id || null,
        quantity: Number(item.quantity)
      })),
      discount_code: coupon?.code || null
    };
  }

  /* =========================================
     CREAR PEDIDO
  ========================================= */

  async function createOrder(orderData) {
    const createEndpoint = IS_CHECKOUT_TEST ? "/checkout/test-create" : "/checkout/create";
    const response = await fetch(`${API_URL}${createEndpoint}`, {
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
      alias || "No configurado";

    getElement("transfer-modal-holder").textContent =
      holder || "No configurado";

    getElement("transfer-modal-total").textContent =
      formatPrice(getEstimatedTransferTotal());

    getElement("transfer-modal-error").textContent = "";

    const warning = getElement("transfer-modal-warning");
    const confirmButton = getElement("confirm-transfer-order");

    const bankDataComplete = Boolean(alias && holder);

    warning.hidden = bankDataComplete;

    if (!bankDataComplete) {
      warning.textContent =
        "Los datos bancarios todavía no están completos. Contactanos antes de realizar la transferencia.";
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

    getElement("transfer-email-link").href =
      buildTransferEmail(order);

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
      mercadopago: IS_CHECKOUT_TEST ? "/payments/mercadopago/test-create" : "/payments/mercadopago/create",
      uala: IS_CHECKOUT_TEST ? null : "/payments/uala/create"
    };

    const endpoint = endpoints[method];

    if (!endpoint) {
      throw new Error("Ualá Bis no está habilitado en esta prueba. Usá Mercado Pago de prueba o transferencia.");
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
    if (methodIsAcordar(getSelectedPaymentMethod()) && selectedShippingMethod !== "retiro_haedo") {
      showMessage("Acordar pago está disponible únicamente para retiro en Haedo.", "error");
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

    if (method === "acordar" && selectedShippingMethod !== "retiro_haedo") {
      showMessage("Acordar pago está disponible únicamente para retiro en Haedo.", "error");
      return;
    }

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

    if (!cart.length) {
      window.location.replace("/shop/");
      return;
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
    updateShippingFields();
    updateAcordarAvailability();

    getElement("shipping-options").addEventListener("change", event => {
      if (event.target.matches('input[name="shipping_method"]')) {
        preferredShippingMethod = event.target.value;
        updateShippingFields();
        updateAcordarAvailability();
        if (event.target.value === "retiro_haedo") updateEpickQuoteMessage("");
        renderSummary();
      }
    });

    [
      "customer_name", "email", "phone", "shipping_street",
      "shipping_number", "shipping_city", "shipping_province",
      "shipping_extra", "postal_code"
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

    document.querySelectorAll(
      'input[name="payment_method"]'
    ).forEach(input => {
      input.addEventListener("change", () => {
        updatePaymentDisplay();
        if (getSelectedShippingMethod() === "epick") requestEpickQuote();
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
