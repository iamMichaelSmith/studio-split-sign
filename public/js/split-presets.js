(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SplitSheetPresets = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  function toCents(value) {
    var amount = Number(value);
    if (!isFinite(amount)) return 0;
    return Math.round(amount * 100);
  }

  function fromCents(cents) {
    return Math.round(cents) / 100;
  }

  function distributeEvenly(count, total) {
    var n = Math.max(0, Number(count) || 0);
    if (!n) return [];
    var totalCents = toCents(total == null ? 100 : total);
    var base = Math.floor(totalCents / n);
    var remainder = totalCents - base * n;
    var shares = [];
    for (var i = 0; i < n; i += 1) {
      shares.push(fromCents(base + (i < remainder ? 1 : 0)));
    }
    return shares;
  }

  function splitEvenly(count) {
    return distributeEvenly(count, 100);
  }

  function findProducerIndex(roles) {
    for (var i = 0; i < roles.length; i += 1) {
      if (/producer/i.test(String(roles[i] || ""))) return i;
    }
    return 0;
  }

  function producerFiftySplitRest(roles) {
    var count = roles.length;
    if (!count) return [];
    if (count === 1) return [100];
    var producerIndex = findProducerIndex(roles);
    var rest = distributeEvenly(count - 1, 50);
    var shares = [];
    var restCursor = 0;
    for (var i = 0; i < count; i += 1) {
      if (i === producerIndex) shares.push(50);
      else {
        shares.push(rest[restCursor]);
        restCursor += 1;
      }
    }
    return shares;
  }

  function autoBalanceTo100(shares) {
    var values = (shares || []).map(function (value) { return Number(value) || 0; });
    var count = values.length;
    if (!count) return [];
    var positive = values.map(function (value) { return Math.max(0, value); });
    var sum = positive.reduce(function (total, value) { return total + value; }, 0);
    if (sum <= 0) return splitEvenly(count);

    var scaled = positive.map(function (value) { return (value / sum) * 100; });
    var flooredCents = scaled.map(function (value) { return Math.floor(toCents(value)); });
    var allocated = flooredCents.reduce(function (total, value) { return total + value; }, 0);
    var remainder = 10000 - allocated;
    var fractionalOrder = scaled.map(function (value, index) {
      return { index: index, fraction: toCents(value) - flooredCents[index] };
    }).sort(function (a, b) {
      return b.fraction - a.fraction || a.index - b.index;
    });
    for (var i = 0; i < remainder; i += 1) {
      flooredCents[fractionalOrder[i % count].index] += 1;
    }
    allocated = flooredCents.reduce(function (total, value) { return total + value; }, 0);
    if (allocated !== 10000) flooredCents[count - 1] += 10000 - allocated;
    return flooredCents.map(fromCents);
  }

  function applyToInputs(fieldName, shares) {
    var inputs = Array.prototype.slice.call(document.querySelectorAll('input[name="' + fieldName + '"]'));
    shares.forEach(function (share, index) {
      if (inputs[index]) inputs[index].value = Number(share).toFixed(2);
    });
  }

  function collectRoles() {
    return Array.prototype.slice.call(document.querySelectorAll('input[name="role"], select[name="role"]'))
      .map(function (el) { return el.value; });
  }

  function applyEven() {
    var writer = document.querySelectorAll('input[name="writerShare"]');
    var shares = splitEvenly(writer.length);
    applyToInputs("writerShare", shares);
    applyToInputs("publisherShare", shares);
    applyToInputs("masterShare", shares);
  }

  function applyProducer50() {
    var shares = producerFiftySplitRest(collectRoles());
    applyToInputs("writerShare", shares);
    applyToInputs("publisherShare", shares);
    applyToInputs("masterShare", shares);
  }

  function applyAutoBalance() {
    var fields = ["writerShare", "publisherShare", "masterShare"];
    fields.forEach(function (field) {
      var inputs = Array.prototype.slice.call(document.querySelectorAll('input[name="' + field + '"]'));
      var balanced = autoBalanceTo100(inputs.map(function (el) { return el.value; }));
      applyToInputs(field, balanced);
    });
  }

  return {
    autoBalanceTo100: autoBalanceTo100,
    applyAutoBalance: applyAutoBalance,
    applyEven: applyEven,
    applyProducer50: applyProducer50,
    producerFiftySplitRest: producerFiftySplitRest,
    splitEvenly: splitEvenly
  };
});
