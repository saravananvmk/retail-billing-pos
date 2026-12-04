(function () {
  const { SUPABASE_URL, SUPABASE_KEY, REDIRECT_URL } = window.APP_CONFIG;
  const sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true }
  });
  window.AuthService = {
    client: sbClient, session: null, shop: null,
    async init(onReady) {
      const { data: { session } } = await sbClient.auth.getSession();
      this.session = session || null;
      if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
        window.Capacitor.Plugins.App.addListener('appUrlOpen', async ({ url }) => {
          if (url && (url.includes('code=') || url.includes('access_token=') || url.includes('auth-callback'))) {
            await sbClient.auth.exchangeCodeForSession(url);
            const { data } = await sbClient.auth.getSession();
            this.session = data.session || null;
            await this.resolveShopAndRender(onReady);
          }
        });
      }
      sbClient.auth.onAuthStateChange(async (_ev, s) => {
        this.session = s || null;
        await this.resolveShopAndRender(onReady);
      });
      await this.resolveShopAndRender(onReady);
    },
    async signInWithGoogle() {
      const { error } = await sbClient.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: REDIRECT_URL }
      });
      if (error) alert('Google login failed: ' + error.message);
    },
    async sendPhoneOtp(phone) {
      const p = phone.trim();
      if (!p.startsWith('+')) return alert('Use format +919876543210');
      const { error } = await sbClient.auth.signInWithOtp({ phone: p });
      if (error) return alert('OTP error: ' + error.message);
      document.getElementById('otpVerifyBox').classList.remove('hidden');
      alert('OTP sent to ' + p);
    },
    async verifyPhoneOtp(phone, token) {
      const { data, error } = await sbClient.auth.verifyOtp({
        phone: phone.trim(),
        token: token.trim(),
        type: 'sms'
      });
      if (error) return alert('Verify error: ' + error.message);
      this.session = data.session;
      await this.resolveShopAndRender();
    },
    async resolveShopAndRender(onReady) {
      const authView = document.getElementById('authView');
      const onbView = document.getElementById('onboardingView');
      const shell = document.getElementById('appShell');
      if (!this.session || !this.session.user) {
        this.shop = null;
        authView.classList.remove('hidden');
        onbView.classList.add('hidden');
        shell.classList.add('hidden');
        return;
      }
      const { data: members } = await sbClient
        .from('shop_members')
        .select('shop_id, role')
        .eq('user_id', this.session.user.id)
        .limit(1);
      if (!members || !members.length) {
        this.shop = null;
        authView.classList.add('hidden');
        onbView.classList.remove('hidden');
        shell.classList.add('hidden');
        return;
      }
      const { data: shops } = await sbClient
        .from('shops')
        .select('*')
        .eq('id', members[0].shop_id)
        .limit(1);
      this.shop = (shops && shops[0]) || { id: members[0].shop_id, name: 'My Retail Shop' };
      authView.classList.add('hidden');
      onbView.classList.add('hidden');
      shell.classList.remove('hidden');
      if (typeof onReady === 'function') onReady(this.shop);
    },
    async createShop(name, phone, gstin, onReady) {
      if (!name.trim()) return alert('Enter shop name');
      const { data: shopRow, error } = await sbClient
        .from('shops')
        .insert([{ name: name.trim(), phone: phone.trim() || null, gstin: gstin.trim() || null }])
        .select()
        .single();
      if (error) return alert('Shop error: ' + error.message);
      const { error: mErr } = await sbClient
        .from('shop_members')
        .insert([{ shop_id: shopRow.id, user_id: this.session.user.id, role: 'owner' }]);
      if (mErr) return alert('Member error: ' + mErr.message);
      this.shop = shopRow;
      await this.resolveShopAndRender(onReady);
    },
    async signOut() {
      await sbClient.auth.signOut();
      this.session = null;
      this.shop = null;
      await this.resolveShopAndRender();
    }
  };
})();
