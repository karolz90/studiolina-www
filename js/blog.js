/* studiolina v2: blog (polubienia i komentarze)
   Uwaga: obecna warstwa zapisu korzysta z localStorage w przeglądarce
   (strona jest statyczna). Żeby polubienia i komentarze były wspólne dla
   wszystkich odwiedzających, wystarczy podmienić metody w obiekcie BlogStore
   na zapytania fetch() do wybranego backendu (np. Supabase, Cloudflare Worker, PHP). */
(function () {
  'use strict';

  var LIKES_PREFIX = 'sl-blog-likes:';
  var COMMENTS_PREFIX = 'sl-blog-comments:';

  /* ---------- warstwa zapisu (adapter localStorage) ---------- */
  var memoryFallback = {};

  function readStorage(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return Object.prototype.hasOwnProperty.call(memoryFallback, key)
        ? memoryFallback[key]
        : fallback;
    }
  }

  function writeStorage(key, value) {
    memoryFallback[key] = value;
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }

  var BlogStore = {
    getLikes: function (postId) {
      var data = readStorage(LIKES_PREFIX + postId, null);
      if (!data || typeof data.count !== 'number') {
        return { count: 0, liked: false };
      }
      return { count: Math.max(0, data.count), liked: Boolean(data.liked) };
    },

    toggleLike: function (postId) {
      var current = this.getLikes(postId);
      var next = {
        liked: !current.liked,
        count: Math.max(0, current.count + (current.liked ? -1 : 1))
      };
      writeStorage(LIKES_PREFIX + postId, next);
      return next;
    },

    getComments: function (postId) {
      var list = readStorage(COMMENTS_PREFIX + postId, []);
      return Array.isArray(list) ? list : [];
    },

    addComment: function (postId, author, body) {
      var list = this.getComments(postId);
      var item = {
        id: 'c-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
        author: author,
        body: body,
        createdAt: new Date().toISOString(),
        local: true
      };
      list.push(item);
      writeStorage(COMMENTS_PREFIX + postId, list);
      return { item: item, list: list };
    },

    deleteComment: function (postId, commentId) {
      var list = this.getComments(postId).filter(function (c) {
        return c.id !== commentId;
      });
      writeStorage(COMMENTS_PREFIX + postId, list);
      return list;
    }
  };

  /* ---------- pomocnicze ---------- */
  function formatDate(iso) {
    try {
      var d = new Date(iso);
      return new Intl.DateTimeFormat('pl-PL', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }).format(d);
    } catch (e) {
      return '';
    }
  }

  function formatCommentsLabel(n) {
    if (n === 1) return '1 komentarz';
    var mod10 = n % 10;
    var mod100 = n % 100;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      return n + ' komentarze';
    }
    return n + ' komentarzy';
  }

  /* ---------- inicjalizacja wpisu ---------- */
  function initPost(postEl) {
    var postId = postEl.getAttribute('data-post-id');
    if (!postId) return;

    var likeBtn = postEl.querySelector('[data-like-btn]');
    var likeCountEl = postEl.querySelector('[data-like-count]');
    var likeLabelEl = postEl.querySelector('[data-like-label]');
    var commentJump = postEl.querySelector('[data-comment-jump]');
    var commentCountEls = Array.prototype.slice.call(postEl.querySelectorAll('[data-comment-count]'));
    var commentsList = postEl.querySelector('[data-comments-list]');
    var commentsEmpty = postEl.querySelector('[data-comments-empty]');
    var form = postEl.querySelector('[data-comment-form]');
    var authorInput = form ? form.querySelector('[name="author"]') : null;
    var bodyInput = form ? form.querySelector('[name="comment"]') : null;
    var honeypotInput = form ? form.querySelector('[name="website"]') : null;
    var statusEl = form ? form.querySelector('[data-form-status]') : null;

    /* --- polubienia --- */
    function renderLike(state, animate) {
      if (!likeBtn) return;
      likeBtn.classList.toggle('is-liked', state.liked);
      likeBtn.setAttribute('aria-pressed', String(state.liked));
      if (likeCountEl) likeCountEl.textContent = String(state.count);
      if (likeLabelEl) likeLabelEl.textContent = state.liked ? 'polubiono' : 'lubię to';
      if (animate && state.liked) {
        likeBtn.classList.remove('is-popping');
        void likeBtn.offsetWidth;
        likeBtn.classList.add('is-popping');
      }
    }

    if (likeBtn) {
      renderLike(BlogStore.getLikes(postId), false);
      likeBtn.addEventListener('click', function () {
        var next = BlogStore.toggleLike(postId);
        renderLike(next, true);
      });
    }

    /* --- komentarze --- */
    function updateCommentCounts(count) {
      commentCountEls.forEach(function (el) {
        el.textContent = String(count);
      });
      if (commentJump) {
        commentJump.setAttribute('aria-label', 'Przejdź do komentarzy (' + formatCommentsLabel(count) + ')');
      }
    }

    function createCommentNode(item, isNew) {
      var li = document.createElement('li');
      li.className = 'comment' + (isNew ? ' is-new' : '');
      li.setAttribute('data-comment-id', item.id);

      var head = document.createElement('div');
      head.className = 'comment__head';

      var meta = document.createElement('div');
      meta.className = 'comment__meta';

      var author = document.createElement('span');
      author.className = 'comment__author';
      author.textContent = item.author;

      var time = document.createElement('time');
      time.className = 'comment__date';
      time.dateTime = item.createdAt;
      time.textContent = formatDate(item.createdAt);

      meta.appendChild(author);
      meta.appendChild(time);
      head.appendChild(meta);

      if (item.local) {
        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'comment__delete';
        del.textContent = 'usuń';
        del.setAttribute('aria-label', 'Usuń komentarz użytkownika ' + item.author);
        del.addEventListener('click', function () {
          var updated = BlogStore.deleteComment(postId, item.id);
          renderComments(updated);
          if (statusEl) {
            statusEl.textContent = 'Komentarz został usunięty.';
            statusEl.classList.remove('is-error');
          }
        });
        head.appendChild(del);
      }

      var text = document.createElement('p');
      text.className = 'comment__body';
      text.textContent = item.body;

      li.appendChild(head);
      li.appendChild(text);
      return li;
    }

    function renderComments(list, newestId) {
      if (!commentsList) return;
      commentsList.textContent = '';
      list.forEach(function (item) {
        commentsList.appendChild(createCommentNode(item, item.id === newestId));
      });
      if (commentsEmpty) {
        commentsEmpty.hidden = list.length > 0;
      }
      updateCommentCounts(list.length);
    }

    renderComments(BlogStore.getComments(postId));

    function setStatus(message, isError) {
      if (!statusEl) return;
      statusEl.textContent = message;
      statusEl.classList.toggle('is-error', Boolean(isError));
    }

    function clearFieldError(input) {
      if (!input) return;
      input.classList.remove('is-invalid');
      input.removeAttribute('aria-invalid');
    }

    if (authorInput) {
      authorInput.addEventListener('input', function () { clearFieldError(authorInput); });
    }
    if (bodyInput) {
      bodyInput.addEventListener('input', function () { clearFieldError(bodyInput); });
    }

    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (honeypotInput && honeypotInput.value.trim() !== '') return;

        var author = authorInput ? authorInput.value.trim() : '';
        var body = bodyInput ? bodyInput.value.trim() : '';

        clearFieldError(authorInput);
        clearFieldError(bodyInput);

        if (!author) {
          if (authorInput) {
            authorInput.classList.add('is-invalid');
            authorInput.setAttribute('aria-invalid', 'true');
            authorInput.focus();
          }
          setStatus('Wpisz swoje imię.', true);
          return;
        }

        if (!body) {
          if (bodyInput) {
            bodyInput.classList.add('is-invalid');
            bodyInput.setAttribute('aria-invalid', 'true');
            bodyInput.focus();
          }
          setStatus('Napisz treść komentarza.', true);
          return;
        }

        var result = BlogStore.addComment(postId, author, body);
        renderComments(result.list, result.item.id);
        form.reset();
        setStatus('Dzięki za komentarz!', false);
      });
    }
  }

  var posts = document.querySelectorAll('.post[data-post-id]');
  Array.prototype.forEach.call(posts, initPost);
})();
