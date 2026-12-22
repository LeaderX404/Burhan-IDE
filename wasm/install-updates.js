    const check = document.getElementById("pwa-check-release");
    const notify = document.getElementById("pwa-notify-release");
    const apply = document.getElementById("pwa-apply-release");
    const tools = document.getElementById("pwa-tools");
    const banner = document.getElementById("pwa-release-banner");
    let registration, available, ignored, checking = false, applying = false, lastCheck = 0, seen;
    const notificationKey = "burhan:pwa:notified:" + worker.href;
    function ask(type, revision) {
      return new Promise((resolve,reject)=>{
        const target = registration?.active;
        if(!target) return reject(new Error("not ready"));
        const channel = new MessageChannel();
        const timer = setTimeout(()=>{channel.port1.close(); reject(new Error("timeout"));},4000);
        channel.port1.onmessage=({data})=>{
          channel.port1.close();
          clearTimeout(timer);
          if(data?.ok) resolve(data);
          else reject(new Error("update unavailable"));
        };
        target.postMessage({type,revision},[channel.port2]);
      });
    }
    async function refreshRelease(quiet = true) {
      const data = await ask("BURHAN_RELEASE_STATUS");
      available = data.available;
      banner.hidden = !available || available===ignored;
      apply.disabled = applying;
      if(available) {
        status.textContent = "تحديث اختياري جاهز. إصدارك الحالي ما زال فعالًا.";
        if ("Notification" in window && Notification.permission==="granted" && seen!==available) {
          try { seen=localStorage.getItem(notificationKey); }catch{}
          if(seen!==available) {
            seen=available;
            try {
              await registration.showNotification("تحديث اختياري لبرهان",{
                body:"افتح برهان لاختيار التحديث. لم يتغيّر إصدارك الحالي.",
                tag:"burhan-release",icon:new URL("icons/icon-192.png",registration.scope).href
              });
              try{localStorage.setItem(notificationKey,seen);}catch{}
            }catch{}
          }
        }
      } else if(!quiet) status.textContent = "لا يوجد تحديث اختياري جاهز.";
    }
    async function checkRelease(user = false) {
      if(checking || !registration || (!user && Date.now()-lastCheck<60000))return;
      checking=true;
      lastCheck=Date.now();
      check.disabled=true;
      try {
        if(navigator.onLine) await registration.update();
        await refreshRelease(!user || !navigator.onLine);
        if(!navigator.onLine && user && !available) status.textContent="لا يوجد اتصال لفحص الإصدارات الجديدة.";
      } catch {
        if(user) status.textContent = "لم يكتمل فحص التحديث. إصدارك الحالي لم يتغيّر.";
      } finally {
        checking=false;
        check.disabled=false;
      }
    }
    apply.addEventListener("click",async()=>{
      if(!available || applying)return;
      const chosen = available;
      applying=true;apply.disabled=true;
      try {
        const result=await ask("BURHAN_APPLY_RELEASE",chosen);
        if(result.active!==chosen || result.available) throw new Error("wrong release");
        available=null;
        banner.hidden=true;
        tools.open=true;
        status.textContent="اخترت التحديث. أعد فتح التطبيق عند الانتهاء؛ لن تُغلق هذه النافذة تلقائيًا.";
      } catch {
        status.textContent="تعذّر تأكيد التحديث. افحص الحالة مجددًا.";
      } finally { applying=false;apply.disabled=false; }
    });
    document.getElementById("pwa-later-release").addEventListener("click",()=>{
      ignored=available;
      banner.hidden=true;
      tools.querySelector("summary").focus();
    });
    check.addEventListener("click",()=>{ignored=null;void checkRelease(true);});
    notify.addEventListener("click",async()=>{
      try {
        const permission=await Notification.requestPermission();
        notify.hidden=permission!=="default";
        if(permission==="granted"){
          await refreshRelease();
          if(!available) status.textContent="إشعارات التحديث مفعّلة أثناء استخدام برهان.";
        } else status.textContent="التنبيهات داخل برهان تظل متاحة.";
      }catch{ status.textContent="تعذّر تفعيل إشعارات النظام."; }
    });
    navigator.serviceWorker.addEventListener("message",event=>{
      if(event.data?.type==="BURHAN_RELEASE_CHANGED") void refreshRelease().catch(()=>{});
    });
    navigator.serviceWorker.addEventListener("controllerchange",()=>void refreshRelease().catch(()=>{}));
    navigator.serviceWorker.register(worker,{scope:new URL("./",worker).href,updateViaCache:"none"}).then(async result=>{
      registration=result;
      await navigator.serviceWorker.ready;
      tools.hidden=false;
      check.hidden=false;
      notify.hidden=!("Notification" in window && Notification.permission==="default" &&
        typeof registration.showNotification==="function");
      void checkRelease();
      window.addEventListener("online",()=>void checkRelease(true));
      window.addEventListener("focus",()=>void checkRelease());
    }).catch(() => {
      if(!status.textContent)status.textContent="تعذّر تجهيز نسخة التثبيت. يمكنك تشغيل المحرر من هذه الصفحة.";
    });
