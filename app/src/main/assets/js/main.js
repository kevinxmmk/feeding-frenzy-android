let moveFishTo = function (clientX, clientY) {

    containerBoundingRect = container.getBoundingClientRect();

    if (parseInt(fishPlayer.style.left) < clientX - containerBoundingRect.left) {
        fishPlayer.src = "./images/Characters/player" + playerNumber + "-right.gif"; // change right
    } else if (parseInt(fishPlayer.style.left) > clientX - containerBoundingRect.left) {
        fishPlayer.src = "./images/Characters/player" + playerNumber + "-left.gif"; // change left
    }

    fishPlayer.style.left = (clientX - containerBoundingRect.left) + 'px';
    fishPlayer.style.top = (clientY - containerBoundingRect.top) + 'px';

    if (clientX >= window.innerWidth - fishPlayer.width) {

        fishPlayer.style.left = window.innerWidth - fishPlayer.width + 'px';
    }

    if (clientY >= window.innerHeight - fishPlayer.height) {

        fishPlayer.style.top = window.innerHeight - containerBoundingRect.top - fishPlayer.height + 'px';
    }

};

container.onmousemove = function (event) {

    moveFishTo(event.clientX, event.clientY);

};

// Kontrol sentuh (HP): ikan mengikuti jari, sama seperti mouse di PC.
// touch-action:none di CSS + preventDefault di sini supaya halaman tidak
// ikut ke-scroll / ke-zoom saat jari menggerakkan ikan.
container.addEventListener('touchstart', function (event) {

    if (event.touches.length > 0) {
        moveFishTo(event.touches[0].clientX, event.touches[0].clientY);
    }
    event.preventDefault();

}, { passive: false });

container.addEventListener('touchmove', function (event) {

    if (event.touches.length > 0) {
        moveFishTo(event.touches[0].clientX, event.touches[0].clientY);
    }
    event.preventDefault();

}, { passive: false });

// Tombol pause (pengganti ESC di HP): perilakunya sama persis seperti
// tombol ESC — tanya "Continue Playing?", kalau tidak lanjut, mulai ulang.
let pauseBtn = document.getElementById("pauseBtn");
let pauseGame = function () {

    if (!confirm("Continue Playing ?"))
        location.reload();

};
pauseBtn.addEventListener('click', pauseGame);
// Tap tombol pause jangan sampai diteruskan ke container (nanti ikannya
// malah loncat ke tombol + kliknya bisa tertelan preventDefault container).
pauseBtn.addEventListener('touchstart', function (event) {
    event.stopPropagation();
}, { passive: true });

document.onkeydown = function (event) {

    if (event.keyCode === 27)
        if (!confirm("Continue Playing ?"))
            location.reload();

    if (event.key === ' ' || event.key === 'Spacebar')
        event.preventDefault();

};


// Helper tap HP: 'touchend' langsung (cegah klik ganda sesudahnya), 'click'
// buat mouse. Tap di HP kadang tertelan keyboard / geser layout sehingga
// 'click' saja tidak bisa diandalkan.
let bindTap = function (el, fn) {
    if (!el) return;
    let lastTouch = 0;
    el.addEventListener('touchend', function (event) {
        event.preventDefault();
        lastTouch = Date.now();
        fn();
    }, { passive: false });
    el.addEventListener('click', function () {
        if (Date.now() - lastTouch < 500) return;
        fn();
    });
};

// Masuk ke game (tombol START): fade dibuat cepat + hilang total supaya
// tidak terasa macet dan tidak menahan sentuhan layar pilih karakter.
let enterName = function () {
    if (playerNa.value === "") return;
    if (nameEnt.dataset.done) return;
    nameEnt.dataset.done = "1";
    playerNa.blur(); // tutup keyboard HP
    nameEnt.style.animationDelay = "0s";
    nameEnt.style.animationDuration = "0.6s";
    nameEnt.classList.add("fadeOutUp");
    setTimeout(function () {
        nameEnt.style.display = "none";
    }, 700);
};
bindTap(btnName, enterName);

// Pilih karakter (pengganti onclick inline di index.html supaya tap HP
// ketangkap; startGame hanya jalan sekali berkat bindTap).
// Pilih karakter: di mode mabar, karakter baru boleh dipilih setelah
// host menekan Mulai (FFMP.pickCharacter yang mengatur); di mode
// single-player perilakunya sama persis seperti sebelumnya.
let pickChar = function (num) {
    if (window.FFMP && FFMP.active) { FFMP.pickCharacter(num); return; }
    selectUp(); setPlayerNumber(num); startGame();
};
bindTap(document.getElementById("charBtn1"), function () { pickChar(1); });
bindTap(document.getElementById("charBtn2"), function () { pickChar(3); });

let UpdateGameGrid = function () {

    CheckEndOfGame();
    CheckGameOver();
    adjustBoard(score, level, playerNumber, lives, seaStarNum);
    // Mabar: host pakai jalur biasa (spawn + tabrakan lokal); klien terima
    // mangsa dari host lewat FFMP.clientTick() (posisi + tabrakan di sana).
    if (window.FFMP && FFMP.active && !FFMP.isHost) {
        FFMP.clientTick();
    } else {
        createEnemyFishes();
        if (window.FFMP && FFMP.active) FFMP.hostTick();
    }
    updateRandomMotion();
    seaStarMotion();
    if (!(window.FFMP && FFMP.active && !FFMP.isHost)) {
        detectCollisionBetweenPlayerFishAndEnemyFishesV2();
        detectCollisionBetweenEnemyFishes();
        moveEnemyFishes();
    }
    detectCollisionBetweenPlayerFishAndSeaStar(fishPlayer, seaStarObj);
    scoreAndLevel();
    showSpecialFish();

};

let startGame = function () {

    // Skor tersimpan: kalau localStorage gagal (mis. WebView memblokir),
    // game tetap jalan dengan skor awal, bukan mati diam-diam.
    try {
        if (localStorage.getObj(playerNa.value) === null)
            localStorage.setObj(playerNa.value, { scoreing: 0, level1time: 4000, level2time: 4000, level3time: 4000, numberOfLives: 0 });

       if (localStorage.getObj("highestScore") ===null)
          localStorage.setObj("highestScore",{name:"dummyUser",value:0});

       if (localStorage.getObj("highestNumLives") ===null)
          localStorage.setObj("highestNumLives",{name:"dummyUser",value:0});

       previousState=localStorage.getObj(playerNa.value);
    } catch (e) {
        previousState = { scoreing: 0, level1time: 4000, level2time: 4000, level3time: 4000, numberOfLives: 0 };
    }


    level = 1;
    lives = 3;
    score = 0;
    seaStarNum = 0;
    second = minutes = hours = 0;
    globalTimeInSeconds=0;
    gameCompleteFlag=false;
    currentPlayerLevel1Time=null;
    currentPlayerLevel2Time=null;
    currentPlayerLevel3Time=null;
    currentPlayerHeighestScore=null;
    currentPlayerFinishNumberOfLives=null;
    currentPlayerTempBadge=[false,false,false];
      fishEnemiesList = [];
    fishPlayer.src = "./images/Characters/player" + playerNumber + "-right.gif";
    backgroundWebm.src = "videos/background.webm";
    backgroundVideo.load();
    removeBadgesFromDashBoard();
    showLevelUpNotificationImage();
    interval = setInterval(UpdateGameGrid, 20);
    t = setInterval(timer, 1000);

    // Mabar: mulai kirim posisi (10x/detik) + kalau host, siarkan mangsa.
    if (window.FFMP && FFMP.active) FFMP.onLocalGameStart();

};

let CheckGameOver = function () {

    if (lives === 0) {
        displayGameOver();
        clearInterval(interval);
        clearInterval(t);
        checkForFinalBadges();
        updateLocalStorage();
        updateCurrentPlayerBadges();
        if (window.FFMP && FFMP.active) FFMP.onLocalGameOver();
    }
};


let CheckEndOfGame = function () {

    if (score === 90) {

        clearInterval(interval);
        clearInterval(t);
        clearInterval(backgroundSound);
        setTimeout(displayCong, 2000);
        fishPlayer.style.display = "none";
        for (let i = 0; i < fishEnemiesList.length; i++)
            container.removeChild(fishEnemiesList[i].element);

        gameCompleteFlag = true;
        checkForFinalBadges();
        updateLocalStorage();
        if (window.FFMP && FFMP.active) FFMP.onLocalWin();

        playLevelUpSound();
    }

};


let setPlayerNumber = function (num) {
    playerNumber = num;
};

let exit = function () {
    location.reload();
};

backgroundSound = setInterval(playUnderWaterSound, 6500);
