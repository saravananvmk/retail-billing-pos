(function () {
  const config = window.APP_CONFIG || {};
  const SUPABASE_URL = config.SUPABASE_URL || '';
  const SUPABASE_KEY = config.SUPABASE_KEY || '';
  const REDIRECT_URL = config.REDIRECT_URL || (window.location.origin + window.location.pathname);

  // 1. Supabase Client Initialization
  if (!window.supabase) {
    console.error('Supabase library not loaded. Check script tag in index.html.');
  }

  const sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: {
      flowType: 'pkce',
      detectSessionInUrl: true,
      persistSession: true,
      autoRefreshToken: true,
      storage: window.localStorage
    }
  });

  window.AuthService = {
    client: sbClient,
    session: null,
    shop: null,
    _onReadyCb: null,

    /**
     * Handle OAuth callback URLs (PKCE auth code or hash tokens)
     */
    async handleAuthCallbackUrl(url) {
      if (!url) return;
      try {
        const extractParam = (targetUrl, key) => {
          const match = targetUrl.match(new RegExp('[?&#]' + key + '=([^&#]+)'));
          return match ? decodeURIComponent(match[1]) : null;
        };

        const code = extractParam(url, 'code');
        const accessToken = extractParam(url, 'access_token');
        const refreshToken = extractParam(url, 'refresh_token');

        if (code) {
          const { data, error } = await sbClient.auth.exchangeCodeForSession(code);
          if (error) {
            console.error('exchangeCodeForSession failed:', error.message);
          } else if (data && data.session) {
            this.session = data.session;
          }
        } else if (accessToken && refreshToken) {
          const { data, error } = await sbClient.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken
          });
          if (error) {
            console.error('setSession with tokens failed:', error.message);
          } else if (data && data.session) {
            this.session = data.session;
          }
        } else if (url.includes('auth-callback')) {
          try {
            await sbClient.auth.exchangeCodeForSession(url);
          } catch (e) {
            console.warn('Direct url code exchange attempt failed:', e);
          }
        }

        const { data: sessData } = await sbClient.auth.getSession();
        if (sessData && sessData.session) {
          this.session = sessData.session;
        }

        await this.resolveShopAndRender(this._onReadyCb);
      } catch (err) {
        console.error('handleAuthCallbackUrl exception:', err);
      }
    },

    /**
     * Initialize authentication state, deep link listeners, and auth observers
     */
    async init(onReady) {
      this._onReadyCb = onReady;

      try {
        const { data: { session }, error } = await sbClient.auth.getSession();
        if (error) console.warn('getSession error:', error.message);
        this.session = session || null;
      } catch (err) {
        console.error('Init getSession failed:', err);
        this.session = null;
      }

      // Setup deep link handler for Capacitor App plugin (appUrlOpen)
      const onUrlOpen = async (url) => {
        if (url && (url.includes('code=') || url.includes('access_token=') || url.includes('auth-callback'))) {
          await this.handleAuthCallbackUrl(url);
        }
      };

      const appPlugin = window.Capacitor?.Plugins?.App || window.Capacitor?.App;
      if (appPlugin && typeof appPlugin.addListener === 'function') {
        appPlugin.addListener('appUrlOpen', ({ url }) => onUrlOpen(url));
      }

      window.addEventListener('appUrlOpen', (event) => {
        const url = event && (event.url || (event.detail && event.detail.url));
        if (url) onUrlOpen(url);
      });

      // Check if current browser/webview window URL contains auth callback params
      if (window.location && (window.location.search || window.location.hash)) {
        const currentUrl = window.location.href;
        if (currentUrl.includes('code=') || currentUrl.includes('access_token=')) {
          await this.handleAuthCallbackUrl(currentUrl);
        }
      }

      // Supabase Auth State Change Listener
      sbClient.auth.onAuthStateChange(async (event, currentSession) => {
        this.session = currentSession || null;
        if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'SIGNED_OUT') {
          await this.resolveShopAndRender(this._onReadyCb);
        }
      });

      await this.resolveShopAndRender(this._onReadyCb);
    },

    /**
     * Google OAuth Sign-in
     */
    async signInWithGoogle() {
      try {
        const { data, error } = await sbClient.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: REDIRECT_URL,
            queryParams: {
              access_type: 'offline',
              prompt: 'consent'
            }
          }
        });

        if (error) {
          alert('Google login failed: ' + error.message);
          return null;
        }
        return data;
      } catch (err) {
        console.error('Google Sign-in Exception:', err);
        alert('Google login error: ' + (err.message || err));
        return null;
      }
    },

    /**
     * Send Phone Mobile OTP
     */
    async sendPhoneOtp(phoneInput) {
      if (!phoneInput) {
        alert('Please enter your mobile phone number.');
        return;
      }

      let phone = String(phoneInput).trim().replace(/[\s-]/g, '');
      if (!phone.startsWith('+')) {
        alert('Please include country code, e.g. +919876543210');
        return;
      }

      try {
        const { data, error } = await sbClient.auth.signInWithOtp({
          phone: phone,
          options: {
            channel: 'sms'
          }
        });

        if (error) {
          alert('Failed to send OTP: ' + error.message);
          return;
        }

        const otpBox = document.getElementById('otpVerifyBox');
        if (otpBox) {
          otpBox.classList.remove('hidden');
        }
        alert('OTP sent successfully to ' + phone);
        return data;
      } catch (err) {
        console.error('Send OTP Exception:', err);
        alert('Error sending OTP: ' + (err.message || err));
      }
    },

    /**
     * Verify Phone Mobile OTP
     */
    async verifyPhoneOtp(phoneInput, otpInput) {
      const phone = String(phoneInput || '').trim().replace(/[\s-]/g, '');
      const token = String(otpInput || '').trim();

      if (!phone) {
        alert('Enter phone number first');
        return;
      }
      if (!token || token.length < 4) {
        alert('Enter a valid verification code');
        return;
      }

      try {
        const { data, error } = await sbClient.auth.verifyOtp({
          phone: phone,
          token: token,
          type: 'sms'
        });

        if (error) {
          alert('OTP Verification failed: ' + error.message);
          return;
        }

        this.session = data.session || null;
        alert('Phone verified successfully!');

        const otpField = document.getElementById('authOtp');
        if (otpField) otpField.value = '';

        await this.resolveShopAndRender(this._onReadyCb);
        return data;
      } catch (err) {
        console.error('Verify OTP Exception:', err);
        alert('Verification error: ' + (err.message || err));
      }
    },

    /**
     * Resolve Shop association or show onboarding/login
     */
    async resolveShopAndRender(onReady) {
      const authView = document.getElementById('authView');
      const onbView = document.getElementById('onboardingView');
      const shell = document.getElementById('appShell');

      if (!this.session || !this.session.user) {
        this.shop = null;
        if (authView) authView.classList.remove('hidden');
        if (onbView) onbView.classList.add('hidden');
        if (shell) shell.classList.add('hidden');
        return;
      }

      try {
        const { data: members, error: mErr } = await sbClient
          .from('shop_members')
          .select('shop_id, role')
          .eq('user_id', this.session.user.id)
          .limit(1);

        if (mErr) console.warn('shop_members query error:', mErr.message);

        if (!members || !members.length) {
          this.shop = null;
          if (authView) authView.classList.add('hidden');
          if (onbView) onbView.classList.remove('hidden');
          if (shell) shell.classList.add('hidden');
          return;
        }

        const { data: shops, error: sErr } = await sbClient
          .from('shops')
          .select('*')
          .eq('id', members[0].shop_id)
          .limit(1);

        if (sErr) console.warn('shops query error:', sErr.message);

        this.shop = (shops && shops[0]) || { id: members[0].shop_id, name: 'My Retail Shop' };
        if (authView) authView.classList.add('hidden');
        if (onbView) onbView.classList.add('hidden');
        if (shell) shell.classList.remove('hidden');

        const readyFn = typeof onReady === 'function' ? onReady : this._onReadyCb;
        if (typeof readyFn === 'function') {
          readyFn(this.shop);
        }
      } catch (err) {
        console.error('Error in resolveShopAndRender:', err);
      }
    },

    /**
     * Create shop record and link user as owner
     */
    async createShop(name, phone, gstin, onReady) {
      if (!name || !name.trim()) {
        alert('Enter a valid shop name');
        return;
      }

      try {
        const { data: shopRow, error } = await sbClient
          .from('shops')
          .insert([{
            name: name.trim(),
            phone: phone ? phone.trim() : null,
            gstin: gstin ? gstin.trim() : null
          }])
          .select()
          .single();

        if (error) {
          alert('Shop creation error: ' + error.message);
          return;
        }

        const { error: mErr } = await sbClient
          .from('shop_members')
          .insert([{
            shop_id: shopRow.id,
            user_id: this.session.user.id,
            role: 'owner'
          }]);

        if (mErr) {
          alert('Shop member error: ' + mErr.message);
          return;
        }

        this.shop = shopRow;
        await this.resolveShopAndRender(onReady || this._onReadyCb);
      } catch (err) {
        console.error('createShop Exception:', err);
        alert('Failed to create shop: ' + (err.message || err));
      }
    },

    /**
     * Sign Out
     */
    async signOut() {
      try {
        await sbClient.auth.signOut();
      } catch (e) {
        console.warn('signOut error:', e);
      }
      this.session = null;
      this.shop = null;
      const otpBox = document.getElementById('otpVerifyBox');
      if (otpBox) otpBox.classList.add('hidden');
      await this.resolveShopAndRender();
    }
  };
})();
