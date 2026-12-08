/* Shared project card + detail-modal rendering.
   Usage: initProjects('grid-id', ['id1','id2'] | null) — null renders all. */
var projectsData = null;

async function initProjects(gridId, featuredIds) {
  var grid = document.getElementById(gridId);
  try {
    var response = await fetch('./assets/data/projects.json?v=2026-12-08d');
    if (!response.ok) throw new Error('HTTP ' + response.status);
    projectsData = await response.json();
    var list = featuredIds
      ? projectsData.projects.filter(function (p) { return featuredIds.indexOf(p.id) !== -1; })
      : projectsData.projects;
    renderProjects(grid, list);
  } catch (error) {
    grid.innerHTML = '<p style="grid-column:1/-1;text-align:center;color:var(--ink-soft)">' +
      'Error loading projects: ' + error.message + '</p>';
  }
}

function renderProjects(grid, list) {
  grid.innerHTML = list.map(function (project) {
    return (
      '<article class="pcard" role="button" tabindex="0" ' +
        'aria-label="Open project: ' + project.shortTitle + '" ' +
        'data-project-id="' + project.id + '">' +
        (project.image
          ? '<div class="pimg"><img src="' + project.image + '" alt="' + (project.imageAlt || project.title) + '" loading="lazy"></div>'
          : '<div class="pimg cover" aria-hidden="true"><span>' + (project.coverText || project.shortTitle) + '</span></div>') +
        '<div class="pbody">' +
          '<span class="cat">' + project.shortCategory + '</span>' +
          '<h3>' + project.shortTitle + '</h3>' +
          '<p>' + project.shortDescription + '</p>' +
          '<span class="read-more">Read more</span>' +
        '</div>' +
      '</article>'
    );
  }).join('');

  var cards = Array.prototype.slice.call(grid.querySelectorAll('.pcard'));
  cards.forEach(function (card) {
    card.addEventListener('click', function () {
      showProjectDetails(card.dataset.projectId);
    });
    card.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        showProjectDetails(card.dataset.projectId);
      }
    });
  });

  /* staggered fade-up reveal from the center of the grid */
  if ('IntersectionObserver' in window && cards.length) {
    var mid = (cards.length - 1) / 2;
    cards.forEach(function (card, i) {
      card.style.setProperty('--enter-delay', (Math.abs(i - mid) * 0.05).toFixed(2) + 's');
      card.classList.add('pre-enter');
    });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        io.disconnect();
        cards.forEach(function (card) { card.classList.add('enter'); });
      });
    }, { threshold: 0.15 });
    /* Trigger from the first card so a long mobile grid appears as soon
       as its content enters the viewport. */
    io.observe(cards[0]);
  }
}

function showProjectDetails(projectId) {
  var project = projectsData.projects.find(function (p) { return p.id === projectId; });
  if (!project) return;

  var content =
    '<div class="modal-top">' +
      '<h1>' + project.title + '</h1>' +
      '<button class="modal-close" onclick="closeProjectModal()" aria-label="Close">✕</button>' +
    '</div>' +
    '<div class="modal-body">' +
      '<div class="meta">' + project.date + ' — ' + project.category + '</div>' +
      '<div class="msec">' +
        '<div class="msec-head">Overview</div>' +
        (project.image
          ? '<div class="overview-grid">' +
              '<p>' + project.overview + '</p>' +
              '<img src="' + project.image + '" alt="' + (project.imageAlt || project.title) + '">' +
            '</div>'
          : '<p>' + project.overview + '</p>') +
      '</div>' +
      bulletSection('My role', project.role) +
      (project.gallery && project.gallery.length
        ? '<div class="msec">' +
            '<div class="msec-head">' + (project.galleryLabel || 'Project images') + '</div>' +
            project.gallery.map(function (item) {
              return '<figure class="project-figure"><img src="' + item.image + '" alt="' + item.alt + '" loading="lazy">' +
                '<figcaption>' + item.caption + '</figcaption></figure>';
            }).join('') +
          '</div>'
        : '') +
      (project.links && project.links.length
        ? '<div class="msec">' +
            '<div class="msec-head">Explore the project</div>' +
            '<ul>' + project.links.map(function (link) {
              return '<li><a class="link-more" href="' + link.url + '" target="_blank" rel="noopener noreferrer">' + link.label + '</a></li>';
            }).join('') + '</ul>' +
          '</div>'
        : '') +
      (project.technical && project.technical.length
        ? '<div class="msec">' +
            '<div class="msec-head">Technical implementation</div>' +
            project.technical.map(function (section) {
              return '<div class="tech-block"><h3>' + section.title + '</h3><ul>' +
                section.points.map(function (pt) { return '<li>' + pt + '</li>'; }).join('') +
                '</ul></div>';
            }).join('') +
          '</div>'
        : '') +
      bulletSection('Impact', project.impact) +
      (project.technologies && project.technologies.length
        ? '<div class="msec">' +
            '<div class="msec-head">' + (project.technologiesLabel || 'Technologies') + '</div>' +
            '<div class="chips">' +
              project.technologies.map(function (t) { return '<span class="chip">' + t + '</span>'; }).join('') +
            '</div>' +
          '</div>'
        : '') +
    '</div>';

  document.getElementById('project-content').innerHTML = content;
  var overlay = document.getElementById('project-modal');
  overlay.classList.add('modal-active');
  /* on sky pages the page content fades out so the sheet sits on open sky */
  document.documentElement.classList.add('modal-open');
  document.body.style.overflow = 'hidden';
  overlay.querySelector('.modal-panel').scrollTop = 0;
}

function bulletSection(heading, points) {
  if (!points || !points.length) return '';
  return '<div class="msec">' +
    '<div class="msec-head">' + heading + '</div>' +
    '<ul>' + points.map(function (pt) { return '<li>' + pt + '</li>'; }).join('') + '</ul>' +
  '</div>';
}

function closeProjectModal() {
  document.getElementById('project-modal').classList.remove('modal-active');
  document.documentElement.classList.remove('modal-open');
  document.body.style.overflow = '';
}

document.addEventListener('click', function (e) {
  if (e.target && e.target.id === 'project-modal') closeProjectModal();
});

document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') closeProjectModal();
});
