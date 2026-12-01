
document.onreadystatechange = function () {

    if (document.readyState === 'complete') {

        loaderOut();

    }

};

let loaderOut = function () {

    // Sekali saja, jangan dobel (dipanggil dari onreadystatechange + fallback).
    if (!load || load.dataset.done) return;
    load.dataset.done = "1";
    load.classList.add("fadeOutUp");
    // Setelah animasi selesai, hilangkan total dari layar supaya tidak
    // menahan sentuhan (z-index 888 menutupi seluruh layar).
    setTimeout(function () {
        load.style.display = "none";
    }, 3200);

};

// Fallback HP: di WebView, document.readyState 'complete' kadang tidak
// pernah tercapai karena video/suara latar (preload) macet saat dimuat,
// jadi loading screen muter selamanya. Paksa masuk ke game setelah 4 detik
// apa pun yang terjadi.
setTimeout(loaderOut, 4000);

let displayGameOver = function () {
    gameOverDiv.style.display = "block";
    gameOverDiv.style.zIndex = 999;
    gameOverDiv.classList.remove("bounceOutUp");
    gameOverDiv.classList.add("bounceInDown");
    GOSound.play();
    fishPlayer.style.display = "none";
    board.style.display = "none";

};

let gameOverUp = function () {
    gameOverDiv.classList.remove("bounceInDown");
    gameOverDiv.classList.add("bounceOutUp");
    fishPlayer.style.display = "block";
    board.style.display = "block";
    setTimeout(function () {

        gameOverDiv.style.display = "none";
        gameOverDiv.style.zIndex = 0;
    }, 1000)

};

let displayCong = function () {
    congDiv.style.display = "block";
    congDiv.style.zIndex = 999;
    congDiv.classList.remove("bounceOutUp");
    congDiv.classList.add("bounceInDown");
    congSound.play();
    fishPlayer.style.display = "none";
    board.style.display = "none";

};

let congUp = function () {
    congDiv.classList.remove("bounceInDown");
    congDiv.classList.add("bounceOutUp");
    fishPlayer.style.display = "block";
    board.style.display = "block";
    setTimeout(function () {

        congDiv.style.display = "none";
        congDiv.style.zIndex = 0;
    }, 1000)

};

let selectUp = function () {

    if (!select || select.dataset.done) return;
    select.dataset.done = "1";
    select.style.animationDelay = "0s";
    select.style.animationDuration = "0.6s";
    select.classList.add("bounceOutUp");
    setTimeout(function () {
        select.style.display = "none";
    }, 700);

};

let viewBadges = function (){
    badgeDiv.style.display = "block" ; 
    badgeDiv.classList.add("bounceInLeft") ;
    badgeDiv.classList.remove("bounceOutLeft") ; 
};

let hideBadges = function (){
    badgeDiv.classList.add("bounceOutLeft") ;
    badgeDiv.classList.remove("bounceInLeft") ; 
    badgeDiv.style.display = "none" ; 
};