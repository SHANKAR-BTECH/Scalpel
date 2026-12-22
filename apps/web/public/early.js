/* A button pressed before the page's code has loaded would send the form the browser's own way: the page reloads and
   nothing is recorded. Until a form is ready (ActForm marks it), hold the press; ActForm sends it once it can. */
document.addEventListener("submit", function (e) {
  var f = e.target;
  if (f && f.getAttribute && f.getAttribute("data-act") === "wait") { e.preventDefault(); f.setAttribute("data-early", "yes"); }
}, true);
