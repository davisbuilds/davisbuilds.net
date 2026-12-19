(function () {
  "use strict";
  const ctx = document.getElementById("film").getContext("2d");
  ctx.fillStyle = "#f2c14e";
  ctx.fillRect(20, 20, 280, 140);
  document.getElementById("cap").textContent = "One request through " + window.HARNESS_DATA.harnesses[0].name + ".";
})();
